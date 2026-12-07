# Druni · Customer CRM

**Live CRM:** [druni-crm.vercel.app](https://druni-crm.vercel.app) · **Code:** [github.com/velascodiazcristina-blip/druni-crm](https://github.com/velascodiazcristina-blip/druni-crm) · University project, individual work · **All customer data is invented**

## The business and the problem
Druni is a Spanish perfumery and cosmetics chain with shops, an online shop and a loyalty app. Customers come back every few weeks to replace products that run out. Today each channel knows the customer differently: the online shop by email, the tills by loyalty card or phone (no email), the app by an app ID. The same person counts two or three times, nobody knows when a customer's serum runs out, and there is no proof that only consented customers are contacted.

This CRM puts every customer under **one identifier**, with **consent per channel**, ready to **activate**.

## The model in one picture
```
src_tienda_online ─┐                          ┌─ compras (purchases)
src_cajas ─────────┼─► contacto_fuente ─► contacto ─┼─ comunicaciones (emails, pushes)
src_app ───────────┘   (which rule matched)   │      ├─ geo_eventos (geofence)
                                              │      └─ muestras (samples)
                                              └─► v_perfil (calculated profile) ─► segments
```
The CRM mints its own `contact_id`. Email, phone and card are only used to find a person, never as the key. Raw sources are never edited.

## The identity rule in five lines
1. **New:** first time a person appears → new contact (1,500).
2. **Same email** (trimmed, lowercase): app ↔ online → merge (317).
3. **Same phone** (digits only, +34 removed): any source → merge (530).
4. **Same card:** app digital card = till loyalty card → merge (97).
5. **Same name and city only** → **review queue, never merged** (3; they are in fact different people).

Checked against the answer key: 1,500 contacts for 1,500 people, none mixed, none split.

## Three strategies
- **S1 · Serum about to run out (journey):** alert at T-10, reminder at T-3, cross-sell at T0, last call at T+7.
- **G1 · Geo push:** push when an app customer with push and location consent walks within 500 m of a shop (150 m: book an appointment).
- **M1 · Active sample:** follow-up at D+3, D+10 and D+21 after a sample given in store.

Each is a rule, not a list. Consent is applied inside every rule. 15% control group per strategy.

## Six data-quality numbers
| Indicator | Count | Of |
|---|---|---|
| Contacts with a usable email | 1,019 | 1,500 (68%) |
| Contacts with email or push consent | 883 | 1,500 (59%) |
| Source records joined to an existing contact | 944 | 2,444 (39%) |
| Records in the review queue | 3 | 2,444 |
| Contacts with no purchase in 24 months | 29 | 1,500 (2%) |
| Contacts reachable on no channel | 617 | 1,500 (41%) |

**Takeaway:** 41% of customers cannot be contacted. Capturing email or push consent at the till is the first thing to fix.

## What we would build next
Nightly automatic refresh of the profile · birthday and points-expiry triggers · consent capture at the till · campaign results (test vs control) on screen.

## Stack
Next.js on Vercel · Supabase (PostgreSQL) · code on GitHub.

- `supabase/` · the SQL, in the order it was run: `1_schema.sql` (tables), `2_identidad.sql` (identity rule), `3_vistas.sql` (profile, strategies, quality), `4_web.sql` (screens).
- `data/` · the invented CSV files loaded into Supabase, and `data/control/clave_respuesta.csv`, the answer key used to check the identity rule.
