# Mini AI Brain

Business language for the AI assistant that answers the owner's questions about Sharma Building Supplies from its documents and records.

## Business

**Company**:
One business whose documents and records the assistant serves, kept fully separate from any other company's. Sharma Building Supplies is the first.
_Avoid_: Tenant, client, org

**Owner**:
The person asking questions in plain language. He never needs to know which file holds an answer.
_Avoid_: User, admin

**Customer**:
A business that buys from the Company on credit and is listed in the customer records.
_Avoid_: Client, buyer, account

**Salesperson**:
The Company employee responsible for a Customer.
_Avoid_: Rep, agent, account manager

## Money

**Invoice**:
A request for payment to a Customer, with an amount, an issue date, a due date and a paid or unpaid status. An invoice is either fully paid or fully owed; partial payment doesn't exist in this model.
_Avoid_: Bill, receipt

**As-of date**:
The date that every overdue calculation is measured against. Normally today, but it can be fixed so that answers are reproducible.
_Avoid_: Current date, run date

**Overdue invoice**:
An unpaid Invoice whose due date is before the As-of date. An invoice due on the As-of date itself is not overdue.
_Avoid_: Late invoice, outstanding invoice

**Days overdue**:
The number of whole days from an Invoice's due date to the As-of date.
_Avoid_: Age, days late

**More than N days overdue**:
Days overdue strictly greater than N. An invoice exactly N days overdue doesn't count.

**Top overdue customer**:
The Customer with the highest total amount across their Overdue invoices. A tie goes to the one with the most Days overdue.
_Avoid_: Worst customer, biggest debtor

## Actions

**Follow-up**:
A task to contact one Customer by a due date, with a short note, assigned to that Customer's Salesperson. Any Customer can have one, overdue or not, and the due date can be today or later, never in the past.
_Avoid_: Reminder, task, ticket

**Preview**:
What the assistant shows the Owner before a Follow-up is recorded. Nothing is saved until the Owner explicitly agrees to that exact Preview, and one Preview can produce at most one Follow-up.
_Avoid_: Draft, confirmation

## Knowledge

**Source**:
The document name and section that an answer's passage comes from. Every answer drawn from documents names its Source.
_Avoid_: Reference, citation link

**Unanswerable question**:
A question whose answer isn't in the Company's documents or records (for example profit, costs, salaries or stock levels). The assistant says it doesn't know instead of estimating, and offers only help it can actually give.
_Avoid_: Out-of-scope query
