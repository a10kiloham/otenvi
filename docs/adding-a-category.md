# Adding or changing a category (worked example)

Nothing here requires code. Categories, their parameter schemas, synonyms, label styles and pictograms are rows in the
`categories` table and are edited in the web UI under **Taxonomy** (or via `POST/PATCH /api/categories`). Items may carry
params the schema does not list; the schema only shapes forms, labels and search.

## Example: "Pneumatic fittings" under Plumbing

1. **Create the category** — Taxonomy → Plumbing → *Add child* → name `Pneumatic fittings`, code `PNEU` (short, uppercase,
   unique; it prints on labels), noun `Pneumatic fitting` (used for composed names), synonyms `push-in, pneumatic, festo, smc`.
2. **Param schema** — add rows in the order you want them on forms and in names:

   | key | label | type | unit | enum values | showOnLabel | inName | match |
   |---|---|---|---|---|---|---|---|
   | `tube_od` | Tube OD | number | m (typed in mm) | 4, 6, 8, 10, 12 | 1 | ✓ | exact |
   | `thread` | Thread | text | | M5, 1/8", 1/4", 3/8" | 1 | ✓ | exact |
   | `thread_standard` | Thread std | enum | | BSPT (R), BSPP (G), NPT, metric | 2 | ✓ | text |
   | `fitting_type` | Type | enum | | straight, elbow, tee, Y, bulkhead, plug | 2 | ✓ | text |
   | `material` | Material | enum | | nylon, brass, stainless | 3 | | text |

   `showOnLabel` 1 = the big value on the label (several 1s are joined), 2/3 = secondary lines. `inName` controls the
   auto-composed name: `Pneumatic fitting 6 mm 1/8" BSPT (R) elbow`. `match` tells search how to compare numbers
   (`nearest` with a tolerance, `gte` for ratings, `exact`).
3. **Label style / pictogram** — inherited from *Plumbing* (`double-rule`) unless overridden; pictogram `pipe` gives the
   generic fitting drawing (see `GET /api/labels/designs` for the catalog).
4. **Start adding items.** Chips on the form are ordered by what you actually pick (`choice_usage`), so after a few
   entries your common sizes float to the top. Type anything not in the list; it is accepted and becomes a suggestion.
5. **Promote ad-hoc fields.** If you keep typing `seal: NBR` into "Other fields", the Fields tab shows it with a count;
   click *Adopt into category* to make it a first-class row in the schema.

## The category list (version 2, 2026-11-16)

Twelve groups, two levels deep, 80 categories: Electronics, Electrical, Computer & networking, Fasteners, Mechanical,
Tools, Plumbing, Heating, ventilation & AC, Household, Maintenance & supplies, Materials & 3D printing, Misc / unsorted.
The first list had 92 choices over three levels and was almost all workshop stock (one category per component family
and per screw head). The owner asked for "fewer choices" and for household things, plumbing, HVAC, more detailed
electrical categories, computer components and maintenance supplies (paint, printer labels).

- **Folded categories keep their kinds.** "Diodes & LEDs" holds what used to be Diodes, LEDs and Optocouplers; "Screws &
  bolts" holds every head type. A category's `extra.variants` lists its kinds: an item is a kind when it has the marking
  param (`colour` for an LED) or a given value (`head: countersunk`). The kind supplies the noun for composed names, the
  label pictogram, the group label in a container's contents ("Socket head cap", not "Screws & bolts"), and its own
  field order, so names compose exactly as they did. Typing "socket cap" in search or Add sets `head: socket cap`.
- **Forms show every field of a folded category** (`effectiveSchema`); names and labels use the item's kind first
  (`itemSchema`).
- **Retired codes still work.** `LEGACY_CATEGORIES` (`packages/shared/src/taxonomy.ts`) maps each old code to its new
  home; `category_code: "SHC"` lands in Screws & bolts with `head: socket cap`, and an old path in a CSV
  ("Electronics / Semiconductors / LEDs") resolves too.
- **Existing databases are migrated once at start-up** (`services/taxonomyV2.ts`, `0008_taxonomy_v2_data`): items move
  with their category, categories and fields a person added are kept, no item is renamed (only the " · Category" tag
  the app appends to typed names is updated), and auto-composed names that would come out differently in a brand-new
  category are kept as they are.

## Changing an existing category

- Rename, move (re-parent) or merge categories freely; item paths and search indexes are re-materialised.
- Editing a schema never rewrites existing items. Values are stored as typed; the unit normaliser re-parses on read, so
  changing a key's unit (e.g. from `m` to `mm`) only changes display defaults.
- Deleting a category moves its items and children to the merge target (default: its parent).

## Restoring defaults

Taxonomy → *Restore defaults* re-creates any seed categories you deleted (by code); it never overwrites your edits.
The seed lives in `packages/shared/src/taxonomy.ts` for new installs.

## If you *do* want a new pictogram

Add a composer in `packages/zpl/src/pictograms/` (primitives only: `^GB ^GC ^GD ^GE`), register it in the catalog, set the
category's `pictogram` field to its name, and check it in the label gallery (`/labels` → Gallery) in both sizes.
