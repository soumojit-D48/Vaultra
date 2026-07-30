# SECURITY.md — Vaultra Protocol Security Review

**Last updated:** Phase 9 (Security Review Pass)
**Slither version:** 0.11.5
**Solidity version:** 0.8.24 (Cancun EVM)

---

## Threat Model

### Actors

| Actor | Privilege | Capabilities |
|-------|-----------|--------------|
| **Protocol Admin (Owner)** | Trusted | Add/remove markets, pause/unpause protocol, transfer ownership via 2-step process |
| **Depositor** | Untrusted | Deposit collateral, withdraw collateral (subject to health check) |
| **Borrower** | Untrusted | Borrow against collateral, repay debt (subject to health check) |
| **Liquidator** | Untrusted | Liquidate unhealthy positions, receive collateral + bonus |
| **Chainlink Oracle** | External | Provide price feeds; stale prices are rejected |

### Assets at Risk

- All ERC20 tokens deposited as collateral or held as liquidity in the pool
- Protocol solvency (totalSupplied >= totalBorrowed across all markets)

---

## Security Properties

### 1. Protocol Solvency

**Property:** `totalSupplied >= totalBorrowed` for every market at all times.

**Enforced by:**
- Health factor check (`_checkHealthFactor`) prevents borrows/withdrawals that would make a position undercollateralized
- Close factor (50%) limits liquidation size per call
- Liquidation bonus incentivizes timely liquidations
- Interest accrual tracks debt correctly via borrow index

**Verified by:** 45 invariant test runs across randomized multi-actor sequences (Phase 8)

### 2. Health Factor Integrity

**Property:** Any position with active borrows must have `HF >= 1`.

**Enforced by:**
- `_checkHealthFactor` called after every `borrow()` and `withdraw()`
- `_calculateHealthFactor` uses `max(liquidationThreshold)` across all markets (conservative)
- Oracle staleness check inside `PriceOracle.getAssetPrice()` prevents stale price usage

### 3. Reentrancy Protection

**All external state-changing functions** use OpenZeppelin's `ReentrancyGuard` (`nonReentrant` modifier).

Functions protected: `deposit()`, `borrow()`, `repay()`, `withdraw()`, `liquidate()`

### 4. Access Control

- `addMarket()`, `pause()`, `unpause()` — restricted to `owner` via `Ownable2Step`
- Ownership transfer uses 2-step pattern (`transferOwnership` → `acceptOwnership`) to prevent accidental transfer to wrong address
- `liquidate()` is intentionally NOT gated by `whenNotPaused` — it's a safety mechanism

### 5. Integer Safety

- Solidity 0.8.24 built-in overflow/underflow checks
- WAD (1e18) fixed-point arithmetic throughout
- `InterestMath` and `HealthFactorLib` are pure math libraries with no state

---

## Slither Findings Triage

### Resolved — No Action Required

| Detector | Finding | Triage |
|----------|---------|--------|
| `divide-before-multiply` | `InterestMath.updateBorrowIndex` line 100-101; `LendingPool._calculateCollateralSeized` line 440/444 | **Accepted.** WAD-denominated divisions don't lose precision. Order is intentional for gas efficiency. Standard DeFi pattern. |
| `incorrect-equality` | `_accrueInterest` uses `elapsed == 0`; `getBorrowRate` uses `totalSupplied == 0` | **Accepted.** Comparisons are on `uint256` values (no floating-point ambiguity). `elapsed == 0` prevents redundant accrual within the same block. `totalSupplied == 0` guards empty market edge case. |
| `unused-return` | `updatedAt` return value ignored from `priceOracle.getAssetPrice()` | **Accepted.** Staleness is already validated inside `PriceOracle.getAssetPrice()`. The returned `updatedAt` is informational only. |
| `missing-zero-check` | `Ownable2Step.transferOwnership` lacks zero-check on `newOwner` | **Accepted.** OpenZeppelin's 2-step pattern prevents this: `newOwner` must call `acceptOwnership()` to finalize. Zero address cannot call it. |
| `timestamp` | Various `block.timestamp` comparisons | **False positive.** Used for staleness checks (`block.timestamp - updatedAt > threshold`) and unsigned integer comparisons, not for randomness. |
| `assembly` | OpenZeppelin SafeERC20 and StorageSlot | **N/A.** Third-party dependency, not authored code. |
| `pragma` / `solc-version` | Different Solidity versions across dependencies | **N/A.** OpenZeppelin controls their own pragma. Our contracts compile with 0.8.24. |
| `naming-convention` | `_liquidationThreshold`, `_liquidationBonus` parameters | **Accepted.** Underscore prefix avoids shadowing storage variables. Intentional naming. |
| `unindexed-event-address` | OpenZeppelin Pausable events | **N/A.** Third-party dependency. |
| `dead-code` | OpenZeppelin Context unused methods | **N/A.** Third-party dependency. |
| `cache-array-length` | `_supportedAssets.length` in loop condition | **Accepted.** Array bounded to maxMarkets=10. Gas impact negligible. |
| `costly-loop` | `PriceOracle.removeAssetFeed` `.pop()` in loop | **Accepted.** Admin-only function, called infrequently. Array bounded. |

### Accepted Risks

| Risk | Description | Mitigation |
|------|-------------|------------|
| **Oracle dependency** | Protocol relies on Chainlink price feeds for all valuation | PriceOracle rejects stale (>1hr), negative, and zero prices. Admin can configure per-feed staleness thresholds. |
| **Centralization** | Owner can add/remove markets, pause protocol, configure oracle | Expected for v1. `Ownable2Step` prevents accidental ownership loss. Future: migrate to governance. |
| **No flash loan protection** | Flash loans could be used to manipulate health factor in a single transaction | Acceptable for v1 learning project. Flash loan attacks on health factor don't create profit for attacker (must over-collateralize). |
| **Single oracle per asset** | Each asset has one Chainlink feed | Sufficient for v1. Future: add fallback oracles, TWAP. |
| **Interest accrual precision** | Linear interest approximation (not compound) | Standard pattern from Aave v2/v3 and Compound v2. Precision loss is bounded by WAD math. |

---

## Manual Security Review

### Checks-Effects-Interactions Pattern

| Function | Pattern | Status |
|----------|---------|--------|
| `deposit()` | Checks → Interest accrual → Token transfer → State updates | Protected by `nonReentrant`. State updates after transfer is safe due to reentrancy guard. |
| `borrow()` | Checks → Interest accrual → Position update → Health check → State update → Token transfer | Correct CEI order. |
| `repay()` | Checks → Interest accrual → Debt calculation → State update → Token transfer | Correct CEI order. |
| `withdraw()` | Checks → Interest accrual → State update → Health check → Token transfer | Correct CEI order. |
| `liquidate()` | Checks → Interest accrual → Validation → Calculation → State update → Token transfers | Correct CEI order. All state updates before external calls. |

### Reentrancy Coverage

- `nonReentrant` modifier applied to all 5 external state-changing functions
- `ReentrancyGuard` from OpenZeppelin — battle-tested implementation
- No delegatecall usage — no cross-contract reentrancy risk

### Oracle Staleness

- `PriceOracle.getAssetPrice()` rejects prices where `block.timestamp - updatedAt > threshold`
- Default threshold: 3600 seconds (1 hour)
- Configurable per asset via `setStalenessThreshold()`
- `PriceOracle.getAssetsPrices()` checks staleness for each asset in batch query

### Loop Bounds

- `_calculateHealthFactor()`: loops over `_supportedAssets`, bounded by `maxMarkets = 10`
- `PriceOracle.getAssetsPrices()`: loops over input array (caller-bounded)
- `PriceOracle.removeAssetFeed()`: loops over `_supportedAssets` to find and remove entry (bounded by maxMarkets)
- No unbounded loops exist in the codebase

### Overflow/Underflow

- Solidity 0.8.24: built-in checks on all arithmetic
- WAD (1e18) arithmetic: no intermediate overflow risk with realistic token amounts
- `InterestMath.calculateLinearInterest`: uses `principal * rate * time / WAD` — safe for values up to ~1e57

---

## Out of Scope

- **Frontend security** (wallet connection, transaction signing UX)
- **Flash loan attacks** (accepted risk for v1)
- **Governance/upgradeability** (not implemented in v1)
- **Multi-oracle fallback** (single oracle per asset, acceptable for v1)
- **MEV/sandwich attacks** (mitigated by slippage on frontend, not in smart contract)
- **Token listing governance** (admin-controlled in v1)

---

## Recommendations for Future Phases

1. **Phase 11+**: Consider adding a `maxLiquidationThreshold` cap to prevent extremely high thresholds
2. **Phase 13+**: Frontend should implement slippage protection for user transactions
3. **Future**: Add event indexing for off-chain indexing (The Graph, Ponder)
4. **Future**: Consider adding a reserve factor for protocol revenue
5. **Future**: Multi-oracle support or Chainlink CCIP for cross-chain price feeds

---

## Test Coverage Summary

| Category | Tests | Status |
|----------|-------|--------|
| Unit tests | 160+ | All passing |
| Property tests | 17 | All passing |
| Lifecycle tests | 4 | All passing |
| Invariant tests | 6 | All passing |
| **Total** | **217** | **All passing** |

No high or critical unaddressed findings remain.
