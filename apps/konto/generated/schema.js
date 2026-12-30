// GENERATED FROM schemas/konto.schema.md — do not edit by hand.

export const schema = {
  "app": "konto",
  "title": "Konto",
  "version": 10,
  "entities": [
    {
      "name": "Customer",
      "title": "Customer",
      "fields": [
        {
          "name": "firstName",
          "type": "text",
          "required": true
        },
        {
          "name": "lastName",
          "type": "text"
        },
        {
          "name": "phone",
          "type": "phone"
        },
        {
          "name": "email",
          "type": "email"
        },
        {
          "name": "notes",
          "type": "text",
          "showOptional": true
        },
        {
          "name": "picture",
          "type": "text",
          "system": true
        }
      ],
      "computed": [
        {
          "name": "balance",
          "from": "Entry",
          "rule": "sum of Entry.amount where Entry.customer = this and Entry.kind = credit, minus sum of Entry.amount where Entry.customer = this and Entry.kind = payment"
        },
        {
          "name": "lastActivity",
          "from": "Entry",
          "rule": "latest Entry.date where Entry.customer = this; empty if the customer has no entries"
        }
      ]
    },
    {
      "name": "Entry",
      "title": "Entry",
      "fields": [
        {
          "name": "customer",
          "type": "ref",
          "target": "Customer"
        },
        {
          "name": "kind",
          "type": "enum",
          "values": [
            "credit",
            "payment",
            "sale"
          ],
          "required": true
        },
        {
          "name": "item",
          "type": "text"
        },
        {
          "name": "quantity",
          "type": "number"
        },
        {
          "name": "unitPrice",
          "type": "money"
        },
        { "name": "costPrice", "type": "money", "min": 0, "system": true },
        {
          "name": "amount",
          "type": "money",
          "required": true,
          "min": 1
        },
        { "name": "grossAmount", "type": "money", "min": 0, "system": true },
        { "name": "discountAmount", "type": "money", "min": 0, "system": true },
        { "name": "discountPerUnit", "type": "money", "min": 0, "system": true },
        { "name": "discountReason", "type": "text", "system": true },
        { "name": "deliveryAmount", "type": "money", "min": 0, "system": true },
        { "name": "note", "type": "text", "system": true },
        { "name": "walkInName", "type": "text", "system": true },
        {
          "name": "cashAmount",
          "type": "money",
          "min": 0
        },
        {
          "name": "transferAmount",
          "type": "money",
          "min": 0
        },
        {
          "name": "date",
          "type": "date",
          "required": true,
          "default": "today"
        },
        {
          "name": "orderId",
          "type": "text",
          "system": true
        },
        {
          "name": "orderNo",
          "type": "number",
          "system": true
        }
      ],
      "validation": [
        "customer is required when kind = credit (a walk-in sale has no customer)",
        "item is required when kind = credit",
        "item is required when kind = sale",
        "amount must be greater than 0"
      ]
    },
    {
      "name": "StockDay",
      "title": "Stock Day",
      "fields": [
        { "name": "date", "type": "date", "required": true, "default": "today" },
        { "name": "item", "type": "text", "required": true },
        { "name": "morningStock", "type": "number", "required": true, "min": 0 },
        { "name": "additions", "type": "number", "min": 0 },
        { "name": "eveningStock", "type": "number", "min": 0 },
        { "name": "sold", "type": "number", "min": 0 },
        { "name": "unitPrice", "type": "money", "min": 0 },
        { "name": "costPrice", "type": "money", "min": 0, "system": true },
        { "name": "salesAmount", "type": "money", "min": 0 },
        { "name": "notes", "type": "text", "showOptional": true }
      ]
    },
    {
      "name": "Good",
      "title": "Good",
      "fields": [
        { "name": "name", "type": "text", "required": true },
        { "name": "costPrice", "type": "money", "required": true, "min": 0 },
        { "name": "sellingPrice", "type": "money", "required": true, "min": 0 },
        { "name": "lowStockAt", "type": "number", "min": 0 },
        { "name": "notes", "type": "text", "showOptional": true }
      ]
    },
    {
      "name": "BottleDeposit",
      "title": "Bottle Deposit",
      "fields": [
        { "name": "customer", "type": "ref", "target": "Customer", "required": true },
        { "name": "date", "type": "date", "required": true, "default": "today" },
        { "name": "bottlesOut", "type": "number", "min": 0 },
        { "name": "cratesOut", "type": "number", "min": 0 },
        { "name": "depositCash", "type": "money", "min": 0 },
        { "name": "depositTransfer", "type": "money", "min": 0 },
        { "name": "collateral", "type": "text" },
        { "name": "bottlesReturned", "type": "number", "min": 0 },
        { "name": "cratesReturned", "type": "number", "min": 0 },
        { "name": "refundCash", "type": "money", "min": 0 },
        { "name": "refundTransfer", "type": "money", "min": 0 },
        { "name": "returnedDate", "type": "date" },
        { "name": "collateralReturned", "type": "boolean" },
        { "name": "returnLog", "type": "text", "system": true },
        { "name": "orderId", "type": "text", "system": true },
        { "name": "orderNo", "type": "number", "system": true }
      ],
      "validation": [
        "bottlesReturned must not exceed bottlesOut; cratesReturned must not exceed cratesOut; bottlesOut and cratesOut each have their own box, either or both",
        "refunds must not exceed the deposit held"
      ]
    },
    {
      "name": "Expense",
      "title": "Expense",
      "fields": [
        { "name": "date", "type": "date", "required": true, "default": "today" },
        { "name": "category", "type": "text", "required": true },
        { "name": "amount", "type": "money", "required": true, "min": 1 },
        { "name": "cashAmount", "type": "money", "min": 0 },
        { "name": "transferAmount", "type": "money", "min": 0 },
        { "name": "note", "type": "text", "showOptional": true }
      ],
      "validation": [
        "amount must be greater than 0; cashAmount plus transferAmount equals amount"
      ]
    }
  ],
  "relations": [
    {
      "from": "Entry.customer",
      "to": "Customer"
    },
    {
      "from": "BottleDeposit.customer",
      "to": "Customer"
    }
  ],
  "reports": [
    {
      "name": "dailySummary",
      "title": "Daily summary",
      "source": "Entry",
      "filter": "date = today",
      "totals": "total credit given today; total payments received today; number of entries today"
    },
    {
      "name": "defaulterList",
      "title": "Debtors",
      "source": "Customer",
      "filter": "balance > 0",
      "order": "oldest unpaid entry first",
      "shows": "customer name, balance, days since their oldest unpaid credit entry"
    },
    {
      "name": "customerStatement",
      "title": "Customer statement",
      "source": "Entry",
      "filter": "customer = selected customer",
      "order": "date, oldest first",
      "totals": "total credit; total paid; balance"
    }
  ],
  "profile": {
    "fields": [
      { "name": "ownerName", "label": "Owner Name" },
      { "name": "shopName", "label": "Shop Name", "display": true },
      { "name": "currency", "label": "Currency", "type": "select", "settings": true },
      { "name": "businessType", "label": "Business Type" },
      { "name": "shopAddress", "label": "Shop Address" },
      { "name": "businessPhone", "label": "Business Phone", "type": "tel" },
      { "name": "shopAddress2", "label": "Second Address (invoice)" },
      { "name": "invoiceSignName", "label": "Invoice Sign-off Name" }
    ],
    "secondLine": ["businessType"]
  }
};
