/* Which cards are commanders, and how often each has been cast from the command zone. The engine does not
   report the extra cost itself, so it is counted here from what happens on the table. */
export function tracker() {
  const found = new Map(); // id -> { name, owner, casts, pending }
  return {
    found,
    see(view) {
      const where = new Map();
      for (const z of view.zones ?? []) for (const c of z.cards) {
        where.set(c.id, z.zone);
        if (z.zone === "command" && !found.has(c.id) && c.identity && ((c.supertypes ?? []).includes("Legendary") || c.types.includes("Creature")))
          found.set(c.id, { name: c.identity.name, owner: c.ownerId, casts: 0, pending: false });
      }
      const onStack = new Set((view.stack ?? []).flatMap((s) => [s.id, s.sourceId]));
      for (const [id, c] of found) {
        const zone = where.get(id);
        if (zone !== "command" && onStack.has(id) && c.zone === "command") c.pending = true;
        else if (c.pending && !onStack.has(id) && zone) { c.casts++; c.pending = false; }
        /* cast and resolved between two looks at the table */
        else if (!c.pending && c.zone === "command" && zone === "battlefield") c.casts++;
        if (!c.pending) c.zone = zone;
      }
    },
    /* the player took back a commander they had started to cast */
    cancel() { for (const c of found.values()) if (c.pending) { c.pending = false; c.zone = "command"; } },
    tax: (id) => 2 * (found.get(id)?.casts ?? 0),
    of: (owner) => [...found].filter(([, c]) => c.owner === owner).map(([id, c]) => ({ id, ...c })),
    name: (id) => found.get(id)?.name ?? "a commander",
  };
}
