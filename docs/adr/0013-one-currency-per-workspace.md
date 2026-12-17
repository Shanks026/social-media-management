# One currency per workspace, relabelled, never converted

A workspace records and shows all its money in one Workspace currency, with a separate Workspace locale for how numbers are written; both live on the Agency profile and only the Owner changes them (spec 3 of ADR 0009, grilled 2026-12-05). We chose this over a currency per Client or per invoice because every agency on Tercero bills in one currency, and per-record currencies would need conversion, mixed-currency totals and a currency column on every money table. Changing the currency relabels existing amounts (₹50,000 becomes $50,000) rather than converting them, so a wrong first choice can be fixed, and there are no exchange rates to store.

## Consequences

- Database functions return plain numbers; a reader that needs the currency takes it from the Agency profile. A future MCP server attaches it to amounts from there.
- Currencies and locales come from fixed lists enforced in the database and mirrored in `src/lib/domain`, like statuses (ADR 0006). Adding one is a migration.
- Tercero's own pricing (the Billing page) stays in INR and is not the Workspace currency.
