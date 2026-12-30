# Konto — Schema

The market trader's credit ledger. Customers take goods on credit and pay back in parts; the paper ledger gets lost, wet, or disputed. This app replaces it, fully offline.

The YAML block below is the single source of truth. Everything in the app is generated from it.

```yaml
app: konto
title: Konto
version: 10

entities:
  - name: Customer
    title: Customer
    fields:
      - { name: firstName, type: text, required: true }
      - { name: lastName, type: text }
      - { name: phone, type: phone }
      - { name: email, type: email }
      - { name: notes, type: text, showOptional: true }
      - { name: picture, type: text, system: true }
    computed:
      - name: balance
        from: Entry
        rule: "sum of Entry.amount where Entry.customer = this and Entry.kind = credit, minus sum of Entry.amount where Entry.customer = this and Entry.kind = payment"
      - name: lastActivity
        from: Entry
        rule: "latest Entry.date where Entry.customer = this; empty if the customer has no entries"

  - name: Entry
    title: Entry
    fields:
      - { name: customer, type: ref, target: Customer }
      - { name: kind, type: enum, values: [credit, payment, sale], required: true }
      - { name: item, type: text }
      - { name: quantity, type: number }
      - { name: unitPrice, type: money }
      - { name: costPrice, type: money, min: 0, system: true }
      - { name: amount, type: money, required: true, min: 1 }
      - { name: grossAmount, type: money, min: 0, system: true }
      - { name: discountAmount, type: money, min: 0, system: true }
      - { name: discountPerUnit, type: money, min: 0, system: true }
      - { name: discountReason, type: text, system: true }
      - { name: deliveryAmount, type: money, min: 0, system: true }
      - { name: note, type: text, system: true }
      - { name: walkInName, type: text, system: true }
      - { name: cashAmount, type: money, min: 0 }
      - { name: transferAmount, type: money, min: 0 }
      - { name: date, type: date, required: true, default: today }
      - { name: orderId, type: text, system: true }
      - { name: orderNo, type: number, system: true }
    validation:
      - "customer is required when kind = credit (a walk-in sale has no customer)"
      - "item is required when kind = credit"
      - "item is required when kind = sale"
      - "amount must be greater than 0"

  - name: StockDay
    title: Stock Day
    fields:
      - { name: date, type: date, required: true, default: today }
      - { name: item, type: text, required: true }
      - { name: morningStock, type: number, required: true, min: 0 }
      - { name: additions, type: number, min: 0 }
      - { name: eveningStock, type: number, min: 0 }
      - { name: sold, type: number, min: 0 }
      - { name: unitPrice, type: money, min: 0 }
      - { name: costPrice, type: money, min: 0, system: true }
      - { name: salesAmount, type: money, min: 0 }
      - { name: notes, type: text, showOptional: true }

  - name: Good
    title: Good
    fields:
      - { name: name, type: text, required: true }
      - { name: costPrice, type: money, required: true, min: 0 }
      - { name: sellingPrice, type: money, required: true, min: 0 }
      - { name: lowStockAt, type: number, min: 0 }
      - { name: notes, type: text, showOptional: true }

  - name: BottleDeposit
    title: Bottle Deposit
    fields:
      - { name: customer, type: ref, target: Customer, required: true }
      - { name: date, type: date, required: true, default: today }
      - { name: bottlesOut, type: number, min: 0 }
      - { name: cratesOut, type: number, min: 0 }
      - { name: depositCash, type: money, min: 0 }
      - { name: depositTransfer, type: money, min: 0 }
      - { name: collateral, type: text }
      - { name: bottlesReturned, type: number, min: 0 }
      - { name: cratesReturned, type: number, min: 0 }
      - { name: refundCash, type: money, min: 0 }
      - { name: refundTransfer, type: money, min: 0 }
      - { name: returnedDate, type: date }
      - { name: collateralReturned, type: boolean }
      - { name: returnLog, type: text, system: true }
      - { name: orderId, type: text, system: true }
      - { name: orderNo, type: number, system: true }
    validation:
      - "bottlesReturned must not exceed bottlesOut; cratesReturned must not exceed cratesOut; bottlesOut and cratesOut each have their own box, either or both"
      - "refunds must not exceed the deposit held"

  - name: Expense
    title: Expense
    fields:
      - { name: date, type: date, required: true, default: today }
      - { name: category, type: text, required: true }
      - { name: amount, type: money, required: true, min: 1 }
      - { name: cashAmount, type: money, min: 0 }
      - { name: transferAmount, type: money, min: 0 }
      - { name: note, type: text, showOptional: true }
    validation:
      - "amount must be greater than 0; cashAmount plus transferAmount equals amount"

relations:
  - { from: Entry.customer, to: Customer }
  - { from: BottleDeposit.customer, to: Customer }

profile:
  fields:
    - { name: ownerName, label: "Owner Name" }
    - { name: shopName, label: "Shop Name", display: true }
    - { name: currency, label: "Currency", type: select, settings: true }
    - { name: businessType, label: "Business Type" }
    - { name: shopAddress, label: "Shop Address" }
    - { name: businessPhone, label: "Business Phone", type: tel }
    - { name: shopAddress2, label: "Second Address (invoice)" }
    - { name: invoiceSignName, label: "Invoice Sign-off Name" }
  secondLine: [businessType]
reports:
  - name: dailySummary
    title: "Daily summary"
    source: Entry
    filter: "date = today"
    totals: "total credit given today; total payments received today; number of entries today"
  - name: defaulterList
    title: "Debtors"
    source: Customer
    filter: "balance > 0"
    order: "oldest unpaid entry first"
    shows: "customer name, balance, days since their oldest unpaid credit entry"
  - name: customerStatement
    title: "Customer statement"
    source: Entry
    filter: "customer = selected customer"
    order: "date, oldest first"
    totals: "total credit; total paid; balance"
```

## Notes for the builder

- **Money correctness is the whole product.** A customer's balance must always equal the sum of their entries. The balance is a computed field — it is never typed in and never stored as an editable value.
- A **payment** may be part cash, part transfer: `cashAmount` and `transferAmount` each have their own box, either or both may be used, and `amount` is always their total. Debtor balances are computed from entries, so they update the moment a payment or credit is saved, edited or deleted.
- **Discount:** per line in Add Entries. Each goods row has a Discount/unit box; the line discount (`discountAmount` = quantity × `discountPerUnit`), gross (`grossAmount` = quantity × selling price) and net (`amount`) calculate automatically, and the customer owes the net. No order-level discount or reason. Reports and History show gross, discount and net for the period; the Owner profit audit shows gross sales, discounts given, net sales and profit after discounts, with each discounted order listed by customer and date.
- **Bottle deposit:** no tab of its own. In Add Entries a Bottle deposit toggle reveals bottles out and crates out in separate boxes (either or both), and the deposit money, which is itself the collateral: tick Cash, Transfer or Both, and Both reveals the deposit cash and deposit transfer split boxes. No separate collateral box. No ID is asked for and no return date is promised or stored; a deposit still out after 7 days reads Overdue. Returns and refunds are recorded against the same record, partial returns included, and the deposit held is always deposit minus refunds. Bottles owed and deposits held sit beside money owed at the front of Reports.
- **Entry note:** one short optional note per order (customer or walk-in), typed in Add Entries, shown on the order card and invoice. Never required, no separate tab.
- **Walk-in name:** a walk-in sale may carry a name (`walkInName`, schema version 10) typed in Add Entries so that sale can be traced later without registering a customer. Never required, no optional label; shown wherever the walk-in appears (entries, search, history, daily report, cash trace, invoice) and carried in backup. Sales is one figure everywhere: customer and walk-in goods are never split into walk-in/immediate sections.
- **Delivery charge:** a toggle in Add Entries, no tab. On, one Delivery charge box appears; the charge saves as its own credit line on the same order (item 'Delivery charge', `deliveryAmount` = the charge), so the customer owes goods net plus delivery and the receipt shows it separate. It is not stock: reconciliation keeps it out of goods credit and states delivery charges on their own line; Owner profit adds delivery charges as income, and the fuel itself is recorded as an Expense.
- **Expenses:** money taken out of the register (lunch, fuel, vehicle repair, anything typed). Record Expense: date, category typed or picked, amount, paid by Cash, Transfer or Both (Both reveals the split boxes, which must add up to the amount), and a note. Expenses show in History, Reports and the reconciliation as money out, and Owner profit is stated after expenses.
- **Reconciliation:** one identity everywhere (Stock per day, History, Reports, Owner): gross stock sales − discounts given = net stock sales (one figure, customer and walk-in goods together); expected money in = sales the evening count revealed + payments received (cash/transfer split) + bottle deposits taken − refunds − expenses paid out. Deposits held are a liability, never income or profit. Credit exceeding net stock sales is flagged.
- **Stock book:** one StockDay record per item per day — morning stock, evening stock, sold, sales amount. Checks are computed at read time, never stored: sold is auto-calculated as morning plus additions minus evening, and sales is auto-calculated as sold times the editable unit price; neither is typed. A legacy record that disagrees is flagged, never silently corrected.
- **Owner section:** cost price and selling price per good, and the profit audit, live behind a separate owner PIN (salted hash on the device, never in the backup). Workers see stock and sales only, never cost or profit. The owner section locks the moment it is left.
- A **credit** entry means goods taken now, to be paid later (`item` says what was taken). A **payment** entry means money received back. Part-payments are normal and expected.
- Debtors is the trader's most-used screen: who owes, how much, and for how long.
- The currency is the owner's setting, not part of the schema: the Naira (NGN, ₦) is the default, and the app renders every `money` value with the configured currency symbol. A book holds one currency, and amounts are plain numbers with no conversion.

- **Price snapshots:** every goods entry stores the unit selling price (and cost) in force when it was sold, and every stock day stores its unit price and cost. Changing a price in Owner changes new entries and today onward only; past entries, stock sales, differences and profit keep the price of their day.
