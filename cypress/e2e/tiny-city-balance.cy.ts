/**
 * Tiny City - Phase 4.5: balancing routes replayed in the real application.
 *
 * The routes come from the development-only balancing tool (demo/tiny-city/tools/balance). Each one
 * is a list of constructions per day, with the daily figures the independent simulation predicts for
 * it. The catalogue of the route is served to the page by an intercept; data/catalog.xml on disk is
 * not touched. Every route is played with real clicks, and every daily report of the application is
 * compared with the prediction.
 *
 * Opt-in, because it plays about 16 games:
 *   npx cypress run --spec cypress/e2e/tiny-city-balance.cy.ts --env balance=true
 * Regenerate the routes with `node demo/tiny-city/tools/balance/detail.mjs`.
 */
const KEYS = [
  'day',
  'income',
  'expenses',
  'migration',
  'population',
  'treasury',
  'happiness',
  'streak',
] as const;

type Route = {
  catalogue: string;
  family: string;
  label: string;
  xml: string;
  won: boolean;
  victoryDay: number | null;
  builds: { day: number; type: string; x: number; y: number }[];
  expected: Record<(typeof KEYS)[number], number>[];
};

const KEYS = [
  'day',
  'income',
  'expenses',
  'migration',
  'population',
  'treasury',
  'happiness',
  'streak',
] as const;

(Cypress.env('balance') ? describe : describe.skip)(
  'Tiny City balancing routes (opt-in: --env balance=true)',
  () => {
    const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
    const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
    const build = (type: string, x: number, y: number) => {
      tool(type).click();
      tile(x, y).click();
      tile(x, y).should('have.attr', 'data-type', type);
    };
    const reports = () =>
      cy
        .get('fx-fore.tiny-city')
        .then($f =>
          Array.from(
            $f[0].getModel().getInstance('history').getInstanceData().documentElement.children,
          ).map(r =>
            Object.fromEntries(Array.from((r as Element).attributes).map(a => [a.name, a.value])),
          ),
        );

    it('replays every route and matches the simulation day by day', () => {
      cy.readFile('demo/tiny-city/tools/balance/routes/routes.json').then((routes: Route[]) => {
        routes.forEach(route => {
          const name = `${route.catalogue} / ${route.family} / ${route.label}`;
          cy.log(
            `**${name}** (${route.won ? `victory on day ${route.victoryDay}` : 'no victory'})`,
          );
          cy.intercept('GET', '**/tiny-city/data/catalog.xml', {
            body: route.xml,
            headers: { 'content-type': 'application/xml' },
          });
          cy.visit('tiny-city/index.html');
          cy.get('#map button.tile').should('have.length', 144);
          tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');

          route.expected.forEach(({ day }) => {
            route.builds.filter(b => b.day === day).forEach(b => build(b.type, b.x, b.y));
            cy.get('.next-day button').click();
            cy.get('.stat-day').should('have.text', String(day + 1));
          });

          reports().then(actual => {
            expect(
              actual.map(r => KEYS.map(k => Number(r[k]))),
              name,
            ).to.deep.equal(route.expected.map(e => KEYS.map(k => e[k])));
            const reached = actual.find(r => r['objective-met'] === '1' && Number(r.streak) >= 5);
            if (route.won) {
              expect(reached, `${name}: the application reports the victory`).to.exist;
              expect(Number(reached.day), `${name}: victory day`).to.equal(route.victoryDay);
            } else {
              expect(reached, `${name}: no victory`).to.equal(undefined);
            }
          });
          if (route.won) cy.get('.goal-reached').should('be.visible');
          else cy.get('.goal-reached').should('not.be.visible');
        });
      });
    });
  },
);
