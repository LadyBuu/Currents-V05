# Family Tree and Social Nodes

The Family Tree page is a read-only relationship explorer. It reads canonical character, parent-child and relationship records from `masterData.data`; it does not create, edit or delete relationship records.

## Page layout

- The character sidebar lists every character, supports live name search and uses a selected-character state. On mobile it opens as an off-canvas drawer from the burger button; the backdrop and Escape close it.
- The two top tabs switch between **Family tree** and **Social nodes**.
- The **People finder** button opens a separate comparison modal. Select two or more people to get relationship facts and the shortest connecting path.
- The topbar follows the other managers: Dashboard, Import, Export, Refresh and Theme.
- The graph supports pointer/touch panning, pinch zoom, wheel zoom, keyboard node selection and Fit.

## Graph scope

The selected character is the root of each view. The graph walks the full connected component for the active relationship category, not merely one generation or one hop.

### Family tree

Includes:
- Biological parent-child edges.
- Legal/adoptive parent-child edges.
- Romantic relationships, including committed relationships and marriage/engagement attributes.

Biological and legal/adoptive parentage are drawn as generational links. Legal/adoptive edges use a dashed line. Foster/social parentage is deliberately excluded from this tab and appears under Social nodes. Romance is drawn separately from parentage.

### Social nodes

Includes all non-family, non-romantic relationship categories currently understood by `KinGraph`, including:
- Friendship.
- Rivalry and enmity.
- Employment.
- Apprenticeship and mastership.
- Guild membership.
- Foster/social parentage edges (for example, foster or social guardianship links stored with `parentType: 'social'`).

Romance remains in Family tree by design. Family and social graphs are kept separate so a large friendship/work network does not turn the family view into an unreadable hairball.

## Family layout

`js/tree/family-layout.js` draws the Family tree tab; `tree-layout.js` still places the Social nodes tab. One row per generation, partners and co-parents side by side, right-angled lines, couples in solid gold (dashed once ended), and each set of parents in its own lane and colour. Rows are ordered to minimise crossings. A tree too large to read opens on the selected character; **Fit** shows all of it.

## People finder

The People finder is independent of the selected-character root. It compares any two or more characters and reports direct family/social facts, relationship chains for indirect connections, and whether no relationship path exists.

The **Filter connections** panel sits above the graph and can include/exclude family, romance, friendship/foster links, rivalry/enmity, work/apprenticeship and ended relationships. Filters apply immediately to the displayed graph in either tab.

For especially dense family networks, change **View** to **Focus on family branch**. The selected character in the sidebar becomes the branch root. Choose ancestors, descendants or both, then set the number of generations to include. Branch expansion follows biological and adoptive parent-child links only; partners and social connections are still drawn when both endpoints are inside the chosen branch, but they do not pull unrelated branches into view. Switch back to **All connected people** to restore the full connected component. **Reset** restores the default view and all relationship categories. These controls affect only the display, never relationship records. The comparison finder always evaluates the full relationship data.

## Data sources

- `masterData.data.characters`: character identity and display metadata.
- `masterData.data.parentChildEdges`: biological, adoptive and other parentage.
- `masterData.data.relationships`: romance and other social relationships.

`js/tree/kin-graph.js` builds a read-only graph and relationship descriptions. `js/tree/family-layout.js` and `js/tree/tree-layout.js` calculate node positions. `js/tree/tree-page.js` handles the page UI, graph filtering, selection, rendering and topbar actions.

## Tests

Run:

```bash
npm run test:browser
```

The family-tree browser regression verifies family/social tab separation, people-finder comparison, mobile character-sidebar behaviour, modal open/close, relationship descriptions and that browsing does not modify saved world data.