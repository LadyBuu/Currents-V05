# Character Economy

This module adds personal cash, optional bank accounts and an auditable one-time payment ledger to Character Manager.

## Financial meaning

- The existing characters[].wealth field remains cash on hand. Existing data and existing industry dividend flows continue to use it.
- masterData.data.characterBankAccounts stores accounts owned by individual characters.
- masterData.data.characterFinancialTransactions stores one-time income, expenses, transfers, deposits, withdrawals and reversals.
- Liquid fortune is cash on hand plus the balances of the character's open bank accounts.

Liquid fortune is not total net worth. Residences, land, investments outside bank accounts, private-company equity, household assets and liabilities are not included yet. Those require explicit ownership and valuation links. Do not copy assets already represented by ResidenceSystem or Industry into a second collection and count them twice.

## Bank account record

masterData.data.characterBankAccounts:

```json
{
  "id": "bank_account_example",
  "characterId": "character_example",
  "name": "Current account",
  "institution": "Example Bank",
  "accountType": "current",
  "currency": "EUR",
  "balance": 0,
  "openedYear": 2019,
  "closedYear": null,
  "status": "open",
  "isPrimary": true,
  "notes": "",
  "createdAt": 0,
  "updatedAt": 0
}
```

## Transaction record

masterData.data.characterFinancialTransactions:

```json
{
  "id": "payment_example",
  "type": "income",
  "fromCharacterId": null,
  "toCharacterId": "character_example",
  "fromAccountId": null,
  "toAccountId": null,
  "amount": 250,
  "currency": "EUR",
  "year": 2019,
  "category": "gift",
  "description": "One-time gift",
  "timestamp": 0,
  "reversedBy": null,
  "reversalOf": null
}
```

A missing payer or recipient represents an external party. A missing account on a character endpoint means cash on hand. Same-character endpoints support deposits and withdrawals. Cash and bank accounts for one character use a single currency; the module rejects mixed-currency accounts and payments because no exchange-rate service exists.

## Workflows

- Create an empty bank account. Creating an account does not create money.
- Record income to cash or a selected bank account.
- Record expenses from cash or a selected bank account. The selected source must have sufficient funds.
- Pay another character. The recipient receives the amount as cash on hand.
- Deposit cash into an account or withdraw from an account into cash.
- Reverse a payment. Reversals are new ledger entries; the original entry remains and points to its reversal.
- Close an account only after its balance reaches zero. Closed accounts remain in the data for historical integrity.

## API

window.CharacterEconomy exposes getFinance(characterId), getBankAccounts(characterId, options), getTransactions(characterId, options), addBankAccount(characterId, input), closeBankAccount(accountId, year), recordPayment(input) and reverseTransaction(transactionId, reason).

Payment input supports fromCharacterId, toCharacterId, fromAccountId, toAccountId, amount, currency, year, category and description. Amounts must be positive. Accounts must belong to the relevant character, account currencies must match, and outgoing payments cannot exceed the selected balance.

## Manual JSON editing and validation

- Keep IDs unique within each collection.
- Every account must reference an existing character.
- Balances and amounts must be finite numbers; transaction amounts must be greater than zero.
- Currency must be a three-letter code such as EUR, GBP or USD. One character cannot mix currencies in cash and bank accounts until exchange-rate conversion is implemented.
- Use integer years.
- Keep transaction account references consistent with their character owner.
- Do not delete transaction history to correct mistakes; use a reversal.
- A closed account should have a zero balance. Never reuse its ID.
- The storage schema (version 5) declares both finance collections in its default factory and normalizer whitelist, so older saves load with empty finance arrays and new finance records survive reloads. The module also defensively creates a missing collection if called before normalization. It does not migrate or rewrite existing character records.

## Load order

Load js/character/character-economy.js after CharacterState and CharacterCommands, and before js/tabs/character-economy-tab.js. Load the tab before character-manager-bootstrap.js so it registers before TabManager initialises.
