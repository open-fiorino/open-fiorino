# Envelopes

A monthly spending plan. Money stays on the accounts; an envelope is only a plan and a counter.

## An envelope

- It has a name, a group (fixed, daily, seasonal), a plan for each month apart, and categories.
- A category belongs to one envelope at most. The database guards it (a key on the category).
- Removing an envelope removes its plans of all months. Transactions stay.
- "For whom": the whole home or one person. A child sees only envelopes made for them, the others all.

## Spent and without an envelope

- An expense is a negative transaction that is not a transfer between own accounts. Transactions count the same way.
- It counts to the envelope its category belongs to. Without a category, or with one outside envelopes, it is "without an envelope".
- Spent in envelopes plus without an envelope is the spending of the month from Transactions.
- "See transactions" opens Transactions with that filter for the month (`noEnvelope=true` in the API).
- A split transaction counts by its parts.

## Overspending and topping up

- Spent over plan: the envelope is red and striped, with a negative amount and the words "too much".
- "Top up from …" moves the plan from another envelope in the same month. The sum of the plan does not change.
- An envelope can give at most what is left in it.

## The Buffer

- One marked envelope for surprises and overspending, made on request. Without it the screens look as before.
- It has no categories and is outside "left" and "to spend". It is shown apart.
- "Top up from the Buffer" is on Envelopes, the dashboard and Bills, at a payment its envelope does not cover. It shows what is left and "undo".
- How it is counted, income without an envelope and the plan of the next month: [calculations.md](calculations.md#buffer-and-income-without-an-envelope).
- It works only with the envelopes method, not with 50/30/20.

## Months

- A plan is saved for a month. A month without a plan has 0 zł in envelopes.
- "Copy the plan" rewrites the plan of the previous month envelope by envelope. The Buffer goes on by itself.
- With the Buffer there is also "Plan for …" the next month: a copy of the plan to change, and a decision about the rest.
- Its message has "undo": the next month's plan and the decision return to what they were. Only the last setting in the home is remembered.
- When someone changed one of these envelopes in the next month in between, "undo" changes nothing and says which ones.

## The first proposal

Without envelopes yet, Bilans proposes one for each category with spending in the 3 months before. The plan is their average (sum ÷ 3), up to full 10 zł. The group is guessed from the name. Everything can be changed before creating them.
