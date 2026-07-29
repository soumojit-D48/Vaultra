# Vaultra

A decentralized lending & borrowing protocol built for learning.

> **Status:** Under development

## Overview

Vaultra is a simplified Aave/Compound-style lending protocol built as a learning project to
understand core DeFi mechanics: collateralized debt positions, Chainlink oracle integration,
interest rate modeling, and liquidation mechanics.

## Quick Start

### Prerequisites

- [Hardhat](https://hardhat.org/) — Solidity development framework
- [pnpm](https://pnpm.io/) — Package manager
- Node.js 20+

### Setup

```bash
# Install Node.js dependencies
pnpm install

# Build contracts
pnpm compile:contracts

# Run tests
pnpm test:contracts

# Run coverage
pnpm coverage:contracts
```

## Project Structure

See [docs/FOLDER_STRUCTURE.md](./docs/FOLDER_STRUCTURE.md) for the full repository layout.

## Documentation

- [PRD](./docs/PRD.md) — Product Requirements
- [Tech Stack](./docs/TECH_STACK.md) — Technology decisions
- [Folder Structure](./docs/FOLDER_STRUCTURE.md) — Repository layout
- [Build Plan](./docs/STEPS.md) — Phased implementation plan
- [Security](./SECURITY.md) — Threat model and mitigations

## License

MIT
