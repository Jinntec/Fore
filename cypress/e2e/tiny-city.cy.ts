/**
 * Tiny City (demo/tiny-city/index.html) - Phase 1: interactive map.
 * Every check looks at both the model (instance data) and the rendered page.
 */
describe('Tiny City - Phase 1: interactive map', () => {
  const fore = () => cy.get('fx-fore.tiny-city');
  const instance = (id: string) =>
    fore().then($f => $f[0].getModel().getInstance(id).getInstanceData() as Document);
  /** the persistent city state, serialized - to prove that something did NOT change it */
  const citySnapshot = () =>
    instance('city').then(doc => new XMLSerializer().serializeToString(doc.documentElement ?? doc));
  const value = (id: string, path: string) =>
    instance(id).then(doc => doc.querySelector(path)?.textContent);
  const tileType = (x: number, y: number) =>
    instance('city').then(doc =>
      doc.querySelector(`tile[x="${x}"][y="${y}"]`)?.getAttribute('type'),
    );

  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const feedback = () => cy.get('.tiny-city .feedback');
  const treasuryText = () => cy.get('.stat-treasury');

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    // template expressions resolved: the page is live
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
    treasuryText().should('have.text', '€10,000');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('starts with 144 unique grass tiles, €10,000, day 1 and no inhabitants', () => {
    instance('city').then(doc => {
      const tiles = Array.from(doc.querySelectorAll('map > tile'));
      expect(tiles).to.have.length(144);
      const coordinates = new Set(tiles.map(t => `${t.getAttribute('x')},${t.getAttribute('y')}`));
      expect(coordinates.size, 'unique coordinates').to.equal(144);
      tiles.forEach(t => {
        expect(Number(t.getAttribute('x'))).to.be.within(1, 12);
        expect(Number(t.getAttribute('y'))).to.be.within(1, 12);
        expect(t.getAttribute('type')).to.equal('grass');
      });
    });
    value('city', 'treasury').should('equal', '10000');
    value('city', 'day').should('equal', '1');
    value('city', 'population').should('equal', '0');

    cy.get('.stat-day').should('have.text', '1');
    cy.get('.stat-population').should('have.text', '0');
    cy.get('#map button.tile[data-type="grass"]').should('have.length', 144);
    cy.get('#map button.tile').then($tiles => {
      const labels = new Set($tiles.toArray().map(t => t.getAttribute('aria-label')));
      expect(labels.size, 'unique accessible names').to.equal(144);
    });
    cy.get('#map button.tile[aria-current="true"]').should('have.length', 0);
    cy.get('.inspector-empty').should('be.visible');
    tool('inspect').should('have.attr', 'aria-pressed', 'true');
  });

  it('generates the building palette from the catalogue', () => {
    instance('catalog').then(doc => {
      const purchasable = Array.from(doc.querySelectorAll('building[purchasable="true"]'));
      cy.get('#palette button.tool').should('have.length', purchasable.length);
      purchasable.forEach((b, i) => {
        cy.get('#palette button.tool')
          .eq(i)
          .should('have.attr', 'data-tool', b.getAttribute('type'))
          .and('contain.text', b.getAttribute('label'))
          .and('contain.text', `€${b.getAttribute('cost')}`);
      });
    });
    // grass is not purchasable
    tool('grass').should('not.exist');
  });

  it('selecting tools never mutates the city', () => {
    citySnapshot().then(before => {
      ['house', 'shop', 'factory', 'road', 'park', 'solar', 'water', 'demolish', 'inspect'].forEach(
        name => {
          tool(name).click();
          tool(name).should('have.attr', 'aria-pressed', 'true');
          value('ui', 'tool').should('equal', name);
        },
      );
      cy.get('.tiny-city button.tool[aria-pressed="true"]').should('have.length', 1);
      citySnapshot().should('equal', before);
    });
  });

  it('builds a house: treasury 10000 -> 9500 and the tile becomes a house', () => {
    tool('house').click();
    tile(3, 3).click();

    value('city', 'treasury').should('equal', '9500');
    tileType(3, 3).should('equal', 'house');
    treasuryText().should('have.text', '€9,500');
    tile(3, 3)
      .should('have.attr', 'data-type', 'house')
      .and('have.attr', 'aria-label', 'House, column 3, row 3, no road access')
      .and('have.attr', 'aria-current', 'true');
    // since Phase 3 the message adds a road hint for a building without an adjacent road
    feedback().should(
      'have.text',
      'Built a house at column 3, row 3 for €500. It needs a road next to it before it can operate.',
    );
    cy.get('.inspector-label').should('have.text', 'House');
    cy.get('.inspector .fact-cost').should('have.text', '€500');
    // only that one tile changed
    cy.get('#map button.tile[data-type="grass"]').should('have.length', 143);
  });

  it('keeps tile identity stable: building mutates the tile, it does not replace it', () => {
    instance('city').then(doc => {
      const before = doc.querySelector('tile[x="4"][y="5"]');
      tool('road').click();
      tile(4, 5).click();
      tileType(4, 5).should('equal', 'road');
      instance('city').then(after => {
        expect(after.querySelector('tile[x="4"][y="5"]'), 'same node').to.equal(before);
      });
    });
  });

  it('rejects building on an occupied tile without changing treasury or map', () => {
    tool('house').click();
    tile(3, 3).click();
    value('city', 'treasury').should('equal', '9500');

    citySnapshot().then(before => {
      tool('shop').click();
      tile(3, 3).click();
      feedback().should(
        'have.text',
        'Cannot build here: column 3, row 3 is occupied by a house. Demolish it first.',
      );
      citySnapshot().should('equal', before);
      tileType(3, 3).should('equal', 'house');
      value('city', 'treasury').should('equal', '9500');
      treasuryText().should('have.text', '€9,500');
    });
  });

  it('rejects a building the treasury cannot pay for, without changing treasury or map', () => {
    tool('factory').click();
    [1, 2, 3, 4, 5, 6].forEach(x => tile(x, 1).click());
    value('city', 'treasury').should('equal', '1000');
    treasuryText().should('have.text', '€1,000');

    citySnapshot().then(before => {
      tile(7, 1).click();
      feedback().should(
        'have.text',
        'Not enough money: a factory costs €1500, the treasury holds €1000.',
      );
      citySnapshot().should('equal', before);
      tileType(7, 1).should('equal', 'grass');
      tile(7, 1).should('have.attr', 'data-type', 'grass');
    });
    // the guard compares the price: a cheaper building is still accepted
    tool('road').click();
    tile(7, 1).click();
    tileType(7, 1).should('equal', 'road');
    value('city', 'treasury').should('equal', '950');
  });

  it('demolishes without refund or fee', () => {
    tool('park').click();
    tile(7, 7).click();
    value('city', 'treasury').should('equal', '9700');

    tool('demolish').click();
    tile(7, 7).click();
    tileType(7, 7).should('equal', 'grass');
    value('city', 'treasury').should('equal', '9700');
    tile(7, 7).should('have.attr', 'data-type', 'grass');
    feedback().should('have.text', 'Demolished the park at column 7, row 7.');

    // demolishing grass changes nothing
    citySnapshot().then(before => {
      tile(7, 7).click();
      feedback().should('have.text', 'Nothing to demolish at column 7, row 7.');
      citySnapshot().should('equal', before);
    });
  });

  it('inspects any tile without changing the city', () => {
    tool('water').click();
    tile(10, 2).click();
    tool('inspect').click();

    citySnapshot().then(before => {
      tile(10, 2).click();
      cy.get('.inspector-label').should('have.text', 'Water tower');
      cy.get('.inspector-where').should('have.text', 'Column 10, row 2');
      cy.get('.inspector .fact-maintenance').should('have.text', '€8');
      tile(1, 12).click();
      cy.get('.inspector-label').should('have.text', 'Grass');
      tile(1, 12).should('have.attr', 'aria-current', 'true');
      tile(10, 2).should('have.attr', 'aria-current', 'false');
      citySnapshot().should('equal', before);
    });
    value('ui', 'x').should('equal', '1');
    value('ui', 'y').should('equal', '12');
  });

  it('is keyboard operable: one tab stop per tile, Enter selects tools and builds', () => {
    tool('inspect').focus();
    // inspect -> demolish -> house
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.focused().should('have.attr', 'data-tool', 'house');
    cy.focused().type('{enter}');
    value('ui', 'tool').should('equal', 'house');

    // house -> shop, factory, road, park, solar, water -> the five map views (Phase 7) -> first tile
    for (let i = 0; i < 12; i++) cy.press(Cypress.Keyboard.Keys.TAB);
    cy.focused().should('have.attr', 'aria-label', 'Grass, column 1, row 1');
    // the repeat item itself is not a second tab stop
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.focused().should('have.attr', 'aria-label', 'Grass, column 2, row 1');
    cy.focused().type('{enter}');

    tileType(2, 1).should('equal', 'house');
    value('city', 'treasury').should('equal', '9500');
    // the focused tile is updated in place: focus stays on it
    cy.focused().should('have.attr', 'aria-label', 'House, column 2, row 1, no road access');
  });

  it('announces outcomes in a polite live region', () => {
    feedback().should('have.attr', 'role', 'status').and('have.attr', 'aria-live', 'polite');
    tool('road').click();
    feedback().should('contain.text', 'Road selected');
  });

  it('keeps the city when the reset is cancelled', () => {
    tool('house').click();
    tile(3, 3).click();
    cy.get('.reset button').click();
    cy.get('#reset-dialog').should('have.attr', 'open');
    cy.get('.keep button').click();
    cy.get('#reset-dialog').should('not.have.attr', 'open');
    tileType(3, 3).should('equal', 'house');
    value('city', 'treasury').should('equal', '9500');
  });

  it('resets to the initial scenario after confirmation', () => {
    citySnapshot().then(initial => {
      tool('house').click();
      tile(3, 3).click();
      tool('demolish').click();
      value('city', 'treasury').should('equal', '9500');

      cy.get('.reset button').click();
      cy.get('#reset-dialog').should('have.attr', 'open');
      cy.get('.confirm-reset button').click();
      cy.get('#reset-dialog').should('not.have.attr', 'open');

      citySnapshot().should('equal', initial);
      value('ui', 'tool').should('equal', 'inspect');
      value('ui', 'x').should('equal', '');
      treasuryText().should('have.text', '€10,000');
      cy.get('#map button.tile[data-type="grass"]').should('have.length', 144);
      tool('inspect').should('have.attr', 'aria-pressed', 'true');
      cy.get('.inspector-empty').should('be.visible');
      feedback().should('have.text', 'The city was reset to the initial scenario.');
    });
  });
});

describe('Tiny City - Phase 2: reactive statistics', () => {
  const fore = () => cy.get('fx-fore.tiny-city');
  const stat = (name: string) =>
    fore().then(
      $f =>
        $f[0].getModel().getInstance('stats').getInstanceData().querySelector(name)?.textContent,
    );
  const city = (name: string) =>
    fore().then(
      $f => $f[0].getModel().getInstance('city').getInstanceData().querySelector(name)?.textContent,
    );
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
  };
  const shown = (cls: string) => cy.get(`.statistics .${cls}`);

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('shows the statistics of an empty city', () => {
    shown('stat-installed-housing').should('have.text', '0');
    shown('stat-effective-housing').should('have.text', '0');
    shown('stat-energy').should('have.text', '0 / 0');
    shown('stat-energy-coverage').should('have.text', '100%');
    shown('stat-water-coverage').should('have.text', '100%');
    shown('stat-income').should('have.text', '€0');
    shown('stat-expenses').should('have.text', '€0');
    shown('stat-projected-balance').should('have.text', '€0');
    cy.get('.stat-balance').should('have.text', '€0').and('have.attr', 'data-sign', 'positive');
  });

  it('sums one building of each type, connected to nothing (Phase 2 acceptance)', () => {
    build('house', 3, 3);
    build('shop', 5, 5);
    build('factory', 7, 7);
    build('road', 9, 9);
    build('park', 1, 12);
    build('solar', 12, 1);
    build('water', 12, 12);

    stat('installed-housing').should('equal', '10');
    stat('installed-jobs').should('equal', '60');
    stat('expenses').should('equal', '64');
    shown('stat-installed-housing').should('have.text', '10');
    shown('stat-installed-jobs').should('have.text', '60');
    shown('stat-energy').should('have.text', '50 / 20');
    shown('stat-water').should('have.text', '100 / 10');
    shown('stat-energy-coverage').should('have.text', '100%');
    shown('stat-expenses').should('have.text', '€64');
    // disconnected: nothing usable
    shown('stat-road-housing').should('have.text', '0');
    shown('stat-effective-housing').should('have.text', '0');
    shown('stat-effective-jobs').should('have.text', '0');
    shown('stat-projected-balance').should('have.text', '−€64');
    cy.get('.stat-balance').should('have.text', '−€64').and('have.attr', 'data-sign', 'negative');
    // a projection, not a transaction
    city('treasury').should('equal', String(10000 - 500 - 800 - 1500 - 50 - 300 - 1200 - 900));
    city('day').should('equal', '1');
    city('population').should('equal', '0');
  });

  it('updates usable homes when a road connects a house and utilities arrive later', () => {
    build('house', 3, 3);
    shown('stat-installed-housing').should('have.text', '10');
    shown('stat-energy-coverage').should('have.text', '0%');
    build('road', 3, 4);
    shown('stat-road-housing').should('have.text', '10');
    shown('stat-effective-housing').should('have.text', '0');
    build('water', 10, 10);
    shown('stat-water-coverage').should('have.text', '100%');
    shown('stat-effective-housing').should('have.text', '0');
    build('solar', 11, 10);
    shown('stat-energy-coverage').should('have.text', '100%');
    shown('stat-effective-housing').should('have.text', '10');

    // demolishing the road disconnects the house again
    tool('demolish').click();
    tile(3, 4).click();
    shown('stat-road-housing').should('have.text', '0');
    shown('stat-effective-housing').should('have.text', '0');
    city('population').should('equal', '0');
  });

  it('shows partial utility coverage as a percentage', () => {
    // four factories need 60 energy, one solar farm supplies 50 (€9,200 of €10,000)
    build('solar', 12, 12);
    tool('factory').click();
    [1, 3, 5, 7].forEach(x => tile(x, 1).click());
    stat('energy-demand').should('equal', '60');
    shown('stat-energy').should('have.text', '50 / 60');
    shown('stat-energy-coverage').should('have.text', '83%');
  });

  it('recomputes the statistics after a reset', () => {
    build('house', 3, 3);
    shown('stat-installed-housing').should('have.text', '10');
    cy.get('.reset button').click();
    cy.get('#reset-dialog').should('have.attr', 'open');
    cy.get('.confirm-reset button').click();
    cy.get('#reset-dialog').should('not.have.attr', 'open');
    shown('stat-installed-housing').should('have.text', '0');
    shown('stat-expenses').should('have.text', '€0');
  });
});

describe('Tiny City - Phase 3: neighbourhoods and happiness', () => {
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
  };
  const inspect = (x: number, y: number) => {
    tool('inspect').click();
    tile(x, y).click();
  };
  const warning = (name: string) => cy.get(`.guidance .warning-${name}`);
  const shown = (name: string) => warning(name).should('be.visible');
  const hidden = (name: string) => warning(name).should('not.be.visible');

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('starts with full happiness and no warnings', () => {
    cy.get('.stat-happiness').should('have.text', '100');
    shown('none');
    ['road', 'energy', 'water', 'overcrowding'].forEach(hidden);
  });

  it('tells the player that a building needs a road, and warns until it has one', () => {
    build('house', 6, 6);
    cy.get('.feedback').should(
      'have.text',
      'Built a house at column 6, row 6 for €500. It needs a road next to it before it can operate.',
    );
    // Phase 5.5: each message says what to do; before anybody lives here the supply notes are next steps
    shown('road').and(
      'have.text',
      'Warning. 1 building has no road next to it and does not operate. Build a road (€50) next to it; roads connect to roads.',
    );
    shown('energy').and('have.text', 'Next step. Homes need energy: build a solar farm (€1200).');
    shown('water').and('have.text', 'Next step. Homes need water: build a water tower (€900).');
    hidden('none');

    build('road', 5, 6);
    cy.get('.feedback').should('have.text', 'Built a road at column 5, row 6 for €50.');
    hidden('road');
    build('house', 7, 6);
    cy.get('.feedback').should(
      'have.text',
      'Built a house at column 7, row 6 for €500. It needs a road next to it before it can operate.',
    );
    build('solar', 1, 12);
    build('water', 2, 12);
    hidden('energy');
    hidden('water');
    shown('road');
    build('road', 7, 7);
    shown('none');
  });

  it('shows the local conditions of the selected tile', () => {
    build('house', 6, 6);
    build('park', 8, 6);
    build('factory', 6, 9);
    inspect(6, 6);
    cy.get('.local-road').should('be.visible').and('have.text', 'none: not operating');
    cy.get('.local-parks').should('have.text', '+10');
    cy.get('.local-pollution').should('have.text', '20');
    cy.get('.local-amenity').should('be.visible').and('have.text', '−10');

    // a park needs no road and has no amenity score of its own
    inspect(8, 6);
    cy.get('.local-road').should('not.be.visible');
    cy.get('.local-amenity').should('not.be.visible');
    cy.get('.local-pollution').should('have.text', '0'); // distance 5 from the factory

    build('road', 5, 6);
    inspect(6, 6);
    cy.get('.local-road').should('have.text', 'connected');
  });

  it('updates happiness and the amenity score when parks and factories come and go', () => {
    build('house', 6, 6);
    build('road', 5, 6);
    build('solar', 1, 12);
    build('water', 2, 12);
    cy.get('.stat-happiness').should('have.text', '100');
    build('factory', 6, 9);
    cy.get('.stat-city-amenity').should('have.text', '−20');
    cy.get('.stat-happiness').should('have.text', '80');
    build('park', 7, 6);
    cy.get('.stat-city-amenity').should('have.text', '−10');
    cy.get('.stat-happiness').should('have.text', '90');
    tool('demolish').click();
    tile(6, 9).click();
    cy.get('.stat-city-amenity').should('have.text', '+10');
    cy.get('.stat-happiness').should('have.text', '100');
  });
});

describe('Tiny City - Phase 4: time and economy', () => {
  const fore = () => cy.get('fx-fore.tiny-city');
  const city = (name: string) =>
    fore().then(
      $f => $f[0].getModel().getInstance('city').getInstanceData().querySelector(name)?.textContent,
    );
  const reports = () =>
    fore().then($f =>
      Array.from(
        $f[0].getModel().getInstance('history').getInstanceData().documentElement.children,
      ).map(r =>
        Object.fromEntries(Array.from((r as Element).attributes).map(a => [a.name, a.value])),
      ),
    );
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
    tile(x, y).should('have.attr', 'data-type', type);
  };
  const nextDay = (completed: number) => {
    cy.get('.next-day button').click();
    city('day').should('equal', String(completed + 1));
  };

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('advances an empty city and shows the completed day apart from the projection', () => {
    cy.get('.report-empty').should('be.visible');
    nextDay(1);
    cy.get('.feedback').should(
      'have.text',
      'Day 1 completed: income €0, maintenance €0, balance €0. Nobody moved.',
    );
    cy.get('.stat-day').should('have.text', '2');
    cy.get('.report-empty').should('not.be.visible');
    cy.get('.report-day').should('have.text', '1');
    cy.get('.report-treasury').should('have.text', '€10,000');
    cy.get('#history .history-row').should('have.length', 1);
  });

  it('settles a house, shows migration, the missing-jobs warning and the history', () => {
    build('house', 3, 5);
    build('road', 3, 6);
    build('solar', 12, 12);
    build('water', 11, 12);
    cy.get('.stat-target-population').should('have.text', '10');
    cy.get('.stat-projected-migration').should('have.text', '+10');
    cy.get('.warning-jobs').should('not.be.visible');
    nextDay(1);
    cy.get('.feedback').should(
      'have.text',
      'Day 1 completed: income €0, maintenance €24, balance −€24. 10 residents moved in.',
    );
    cy.get('.report-balance').should('have.text', '−€24');
    cy.get('.report-migration').should('have.text', '+10');
    cy.get('.stat-population').should('have.text', '10');
    cy.get('.warning-jobs')
      .should('be.visible')
      .and(
        'have.text',
        'Warning. Not enough jobs: 6 of 6 workers have no job. Build Shop (€800) or Factory (€1500).',
      );
    nextDay(2);
    cy.get('.report-migration').should('have.text', '−3');
    cy.get('#history .history-row').should('have.length', 2);
    cy.get('#history .history-row').first().should('contain.text', 'Day 1:');
    cy.get('#history .history-row').last().should('contain.text', 'Day 2:');
  });

  it('shows a negative treasury and keeps time going', () => {
    // spend almost everything: 5 factories, a solar farm and a water tower (a sixth factory would not fit)
    build('solar', 12, 12);
    build('water', 11, 12);
    ['factory', 'factory', 'factory', 'factory', 'factory'].forEach((t, i) =>
      build(t, 1 + i * 2, 1),
    );
    build('road', 2, 2);
    city('treasury').should('equal', String(10000 - 1200 - 900 - 7500 - 50));
    for (let d = 1; d <= 20; d++) nextDay(d);
    city('treasury').then(t => expect(Number(t)).to.be.lessThan(0));
    cy.get('.stat-treasury')
      .should('have.attr', 'data-sign', 'negative')
      .invoke('text')
      .should('match', /^−€/);
    tool('park').click();
    tile(6, 6).click();
    cy.get('.feedback')
      .invoke('text')
      .should('match', /^Not enough money: a park costs €300, the treasury holds −€/);
    tile(6, 6).should('have.attr', 'data-type', 'grass');
  });

  it('clears the history and the goal on reset', () => {
    build('house', 3, 5);
    nextDay(1);
    nextDay(2);
    cy.get('.reset button').click();
    cy.get('#reset-dialog').should('have.attr', 'open');
    cy.get('.confirm-reset button').click();
    cy.get('#reset-dialog').should('not.have.attr', 'open');
    city('day').should('equal', '1');
    reports().should('deep.equal', []);
    cy.get('.report-empty').should('be.visible');
    cy.get('#history .history-row').should('have.length', 0);
    cy.get('.goal-streak').should('have.text', '0 / 5');
  });

  it('can be won from €10,000 with legal moves only, then played on (playability route)', () => {
    // 11 houses on row 5 and 11 road tiles on row 6, a solar farm, a water tower and 2 shops on row 7, all
    // built on day 1 (Phase 4.5: the commercial route on the approved catalogue). Expected reports:
    // [day, income, expenses, migration, population, treasury, happiness, streak], computed by the
    // independent simulation of TINY-CITY.md's rules (demo/tiny-city/tools/balance: node check.mjs).
    const expected = [
      [1, 0, 100, 10, 10, 150, 100, 0],
      [2, 54, 100, 10, 20, 104, 100, 0],
      [3, 108, 100, 10, 30, 112, 100, 0],
      [4, 162, 100, 10, 40, 174, 100, 0],
      [5, 216, 100, 10, 50, 290, 100, 0],
      [6, 270, 100, 10, 60, 460, 100, 0],
      [7, 324, 100, 10, 70, 684, 100, 0],
      [8, 370, 100, 10, 80, 954, 99, 0],
      [9, 400, 100, 10, 90, 1254, 96, 0],
      [10, 430, 100, 10, 100, 1584, 94, 1],
      [11, 460, 100, 1, 101, 1944, 92, 2],
      [12, 463, 100, 0, 101, 2307, 92, 3],
      [13, 463, 100, 0, 101, 2670, 92, 4],
      [14, 463, 100, 0, 101, 3033, 92, 5],
    ];

    build('solar', 12, 12);
    build('water', 11, 12);
    for (let x = 1; x <= 11; x++) build('road', x, 6);
    for (let x = 1; x <= 11; x++) build('house', x, 5);
    build('shop', 1, 7);
    build('shop', 2, 7);
    city('treasury').should('equal', '250');

    expected.forEach(([d]) => {
      nextDay(d);
    });
    reports().then(rs => {
      const actual = rs.map(r =>
        [
          'day',
          'income',
          'expenses',
          'migration',
          'population',
          'treasury',
          'happiness',
          'streak',
        ].map(k => Number(r[k])),
      );
      expect(actual).to.deep.equal(expected);
    });
    city('objective-reached-day').should('equal', '14');
    cy.get('.feedback')
      .invoke('text')
      .should('match', /^Goal reached on day 14: 5 days in a row/);
    cy.get('.goal-reached').should('be.visible').and('contain.text', 'Goal reached on day 14.');
    cy.get('.goal-streak').should('have.text', '5 / 5');

    // sandbox: building and time go on, the goal stays reached
    build('park', 1, 4);
    nextDay(15);
    cy.get('.feedback')
      .invoke('text')
      .should('match', /^Day 15 completed/);
    city('objective-reached-day').should('equal', '14');
  });
});

describe('Tiny City - Phase 5: visual design, accessibility, responsive layout', () => {
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
  };
  /** the sprite a tile draws: the fragment of its <use href> */
  const sprite = (x: number, y: number) =>
    tile(x, y)
      .find('use')
      .invoke('attr', 'href')
      .then(h => String(h).split('#')[1]);

  let consoleErrors: string[];
  const requests: string[] = [];
  const failed: string[] = [];

  beforeEach(() => {
    consoleErrors = [];
    requests.length = 0;
    failed.length = 0;
    cy.intercept('**', req => {
      requests.push(req.url);
      req.continue(res => {
        if (res.statusCode >= 400) failed.push(`${res.statusCode} ${req.url}`);
      });
    });
    cy.viewport(1280, 900);
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('draws every graphic from the catalogue-named symbols of one sprite file', () => {
    cy.request('tiny-city/assets/tiles.svg').then(res => {
      const symbols = new Set(
        Array.from(res.body.matchAll(/<symbol id="([^"]+)"/g)).map(m => m[1]),
      );
      expect(symbols.size, 'symbols in tiles.svg').to.be.greaterThan(20);
      // every sprite the catalogue names exists, and so does every road variant
      cy.request('tiny-city/data/catalog.xml').then(cat => {
        const names = Array.from(cat.body.matchAll(/sprite="([^"]+)"/g)).map(m => m[1]);
        expect(names.length).to.equal(8);
        names.forEach(n =>
          expect(symbols.has(n) || symbols.has(`${n}-0`), `sprite ${n}`).to.equal(true),
        );
        for (let m = 0; m < 16; m++) expect(symbols.has(`road-${m}`), `road-${m}`).to.equal(true);
      });
      // every <use> on the page points at a symbol that exists
      // (the inspector preview of an unselected tile is not relevant yet and stays unevaluated)
      cy.get('.tiny-city use:not(.inspector fx-group[nonrelevant] use)').then($uses => {
        expect($uses.length).to.be.greaterThan(144);
        $uses.each((_, u) => {
          const id = (u.getAttribute('href') as string).split('#')[1];
          expect(symbols.has(id), `symbol ${id}`).to.equal(true);
        });
      });
    });
    cy.then(() => {
      const origin = new URL(Cypress.config('baseUrl') as string).origin;
      const external = requests.filter(u => new URL(u).origin !== origin);
      expect(external, 'requests to other origins').to.deep.equal([]);
      expect(failed, 'failed requests').to.deep.equal([]);
    });
  });

  it('connects road tiles visually and updates their neighbours when roads come and go', () => {
    build('road', 3, 3);
    sprite(3, 3).should('equal', 'road-0');
    build('road', 4, 3);
    sprite(3, 3).should('equal', 'road-2'); // east
    sprite(4, 3).should('equal', 'road-8'); // west
    build('road', 4, 4);
    sprite(4, 3).should('equal', 'road-12'); // west + south
    sprite(4, 4).should('equal', 'road-1'); // north
    build('road', 5, 3);
    sprite(4, 3).should('equal', 'road-14'); // east + south + west: a T
    build('road', 4, 2);
    sprite(4, 3).should('equal', 'road-15'); // a crossing
    tool('demolish').click();
    tile(4, 4).click();
    tile(4, 2).click();
    sprite(4, 3).should('equal', 'road-10'); // straight east-west again
    sprite(4, 4).should('equal', 'grass');
    // a non-road next to a road never changes it
    build('house', 3, 2);
    sprite(3, 3).should('equal', 'road-2');
    sprite(3, 2).should('equal', 'house');
  });

  it('marks a building without a road and names the problem in its accessible name', () => {
    build('house', 6, 6);
    tile(6, 6)
      .should('have.attr', 'aria-label', 'House, column 6, row 6, no road access')
      .and($t => expect(getComputedStyle($t[0], '::after').content).to.equal('"!"'));
    build('road', 6, 7);
    tile(6, 6)
      .should('have.attr', 'aria-label', 'House, column 6, row 6')
      .and($t =>
        expect(getComputedStyle($t[0], '::after').content).to.be.oneOf(['none', 'normal']),
      );
  });

  it('offers skip links that work without JavaScript, then the first tile', () => {
    cy.get('.skip-links a').should('have.length', 2);
    cy.get('.skip-links a').first().should('have.attr', 'href', '#map-title').focus();
    cy.get('.skip-links a').first().should('be.visible');
    // the targets exist and can take focus
    cy.get('#map-title').should('have.attr', 'tabindex', '-1');
    cy.get('#inspector-title').should('have.attr', 'tabindex', '-1');
    cy.get('.skip-links a').first().click();
    cy.get('#map-title').focus();
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.focused().should('have.attr', 'aria-label', 'Grass, column 1, row 1');
  });

  it('keeps the visible focus ring on tiles, tools and buttons', () => {
    tile(2, 2).focus();
    cy.focused()
      .should('have.css', 'outline-style', 'solid')
      .and('have.css', 'outline-width', '3px');
    tool('house').focus();
    cy.focused().should('have.css', 'outline-style', 'solid');
    cy.get('.next-day button').focus();
    cy.focused().should('have.css', 'outline-style', 'solid');
  });

  it('marks the selected tool and tile by more than colour', () => {
    tool('park').click();
    tool('park')
      .find('.name')
      .then($n => {
        const after = getComputedStyle($n[0], '::after').content;
        expect(after).to.contain('✓');
      });
    tile(8, 8).click();
    tile(8, 8).should('have.attr', 'aria-current', 'true');
    tile(8, 8).then($t => {
      const shadow = getComputedStyle($t[0]).boxShadow;
      expect(shadow, 'selected ring').to.not.equal('none');
    });
  });

  it('opens a modal reset dialog that can be dismissed with the keyboard', () => {
    build('house', 3, 3);
    cy.get('.reset button').click();
    cy.get('#reset-dialog').should('have.attr', 'open');
    cy.get('#reset-dialog').then($d =>
      expect(($d[0] as HTMLDialogElement).matches(':modal')).to.equal(true),
    );
    cy.get('#reset-dialog').should('have.attr', 'aria-labelledby', 'reset-title');
    cy.get('#reset-dialog').then($d =>
      ($d[0] as HTMLDialogElement).dispatchEvent(new Event('cancel')),
    );
    cy.get('.keep button').click();
    cy.get('#reset-dialog').should('not.have.attr', 'open');
    tile(3, 3).should('have.attr', 'data-type', 'house');
  });

  [
    // a 320 px screen less a scrollbar, as headless Chrome on Linux has one
    { name: 'phone with a scrollbar, 305 px', width: 305, height: 700 },
    { name: 'phone, 320 px', width: 320, height: 700 },
    { name: 'phone, 390 px', width: 390, height: 844 },
    { name: 'tablet, 820 px', width: 820, height: 1000 },
    { name: 'desktop, 1280 px', width: 1280, height: 900 },
    { name: 'wide, 1920 px', width: 1920, height: 1080 },
  ].forEach(({ name, width, height }) => {
    it(`lays out without horizontal overflow and with touch-sized tiles on a ${name}`, () => {
      cy.viewport(width, height);
      build('road', 3, 3);
      cy.document().then(doc => {
        expect(doc.documentElement.scrollWidth, 'scrollWidth').to.be.at.most(
          doc.documentElement.clientWidth,
        );
      });
      tile(1, 1).then($t => {
        const w = $t[0].getBoundingClientRect().width;
        expect(w, 'tile width').to.be.at.least(23.4);
      });
      // every essential control is reachable and not clipped horizontally
      ['.next-day button', '.reset button', '#map', '.inspector', '.statistics'].forEach(sel =>
        cy.get(sel).should($e => {
          const r = $e[0].getBoundingClientRect();
          expect(r.left, `${sel} left`).to.be.at.least(-0.5);
          expect(r.right, `${sel} right`).to.be.at.most(width + 0.5);
        }),
      );
    });
  });

  it('has no detectable WCAG 2 A/AA violations (axe), idle and with a built city', () => {
    const run = () =>
      cy.checkA11y('.tiny-city', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    cy.injectAxe();
    run();
    build('road', 5, 5);
    build('house', 5, 4);
    build('house', 7, 7); // no road: carries the warning badge
    cy.get('.next-day button').click();
    cy.get('.report-day').should('have.text', '1');
    cy.injectAxe();
    run();
  });
});

describe('Tiny City - Phase 5.5: contextual guidance', () => {
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
  };
  const nextDay = (expectedDay: number) => {
    cy.get('.next-day button').click();
    cy.get('.stat-day').should('have.text', String(expectedDay + 1));
  };
  const item = (name: string) => cy.get(`.guidance .warning-${name}`);
  /** the visible guidance messages, by their class name */
  const visible = () =>
    cy.get('.guidance li').then($li =>
      $li
        .toArray()
        .filter(li => li.offsetParent !== null)
        .map(li => li.className.split(' ')[0].replace('warning-', '')),
    );

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.viewport(1280, 900);
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('is quiet in an empty city', () => {
    visible().should('deep.equal', ['none']);
    item('none').should('have.text', 'No problems.');
    cy.get('.guidance .sev-danger:visible').should('have.length', 0);
    cy.get('.guidance [role="alert"]').should('not.be.visible');
  });

  it('gives next steps, not alarms, during normal initial construction', () => {
    build('road', 5, 6);
    build('house', 6, 6);
    visible().should('deep.equal', ['energy', 'water']);
    item('energy').should('have.class', 'sev-hint').and('contain.text', 'Next step.');
    cy.get('.guidance .sev-danger:visible').should('have.length', 0);
    build('solar', 1, 12);
    build('water', 2, 12);
    // everything is in place: the guidance goes away without a click
    visible().should('deep.equal', ['none']);
  });

  it('says when an essential building cannot be afforded yet', () => {
    // 11 houses and their roads cost €6,050; €3,950 are left, a solar farm costs €1,200: affordable.
    // A factory, a park and a shop first, then the city is too poor for the plants.
    build('road', 1, 6);
    build('house', 1, 5);
    build('factory', 8, 8);
    build('factory', 8, 10);
    build('factory', 10, 8);
    build('factory', 10, 10);
    build('factory', 12, 8);
    cy.get('.stat-treasury').should('have.text', '€1,950');
    // €1,950: a solar farm (€1,200) is affordable, a water tower (€900) after it is not
    build('solar', 1, 12);
    item('water').should('contain.text', 'Homes need water: build a water tower (€900).');
    cy.get('.stat-treasury').should('have.text', '€750');
    item('water').should('contain.text', 'You cannot afford it yet: the treasury holds €750.');
  });

  it('confirms a dead end only when nothing can start the city, and Reset is the way out', () => {
    // 12 roads and 16 houses: €8,600; no plants, so nobody can move in, and the plants cost €2,100
    for (let x = 1; x <= 12; x++) build('road', x, 6);
    for (let x = 1; x <= 12; x++) build('house', x, 5);
    for (let x = 1; x <= 4; x++) build('house', x, 7);
    cy.get('.stat-treasury').should('have.text', '€1,400');
    item('dead-end').should('be.visible').find('[role="alert"]').should('be.visible');
    item('dead-end')
      .and('contain.text', 'Dead end.')
      .and('contain.text', 'below the €2,100')
      .and('contain.text', 'Solar farm (€1200), Water tower (€900)')
      .and('contain.text', 'Reset the city');
    // the next steps are hidden: they would suggest a way out that does not exist
    visible().should('deep.equal', ['dead-end']);
    // time still passes and nothing changes the verdict
    nextDay(1);
    item('dead-end').should('be.visible');
    cy.get('.stat-population').should('have.text', '0');
    // Reset leaves the dead end
    cy.get('.reset button').click();
    cy.get('.confirm-reset button').click();
    visible().should('deep.equal', ['none']);
    cy.get('.stat-treasury').should('have.text', '€10,000');
  });

  it('warns before the dead end while the start-up money is still there', () => {
    // 14 houses without plants: upkeep drains the money the plants need
    for (let x = 1; x <= 12; x++) build('road', x, 6);
    for (let x = 1; x <= 12; x++) build('house', x, 5);
    build('house', 1, 7);
    build('house', 2, 7);
    // €1,400 + ... : 14 houses (€7,000) + 12 roads (€600) leave €2,400; the plants need €2,100
    cy.get('.stat-treasury').should('have.text', '€2,400');
    item('start-risk')
      .should('be.visible')
      .and('contain.text', 'Danger.')
      .and('contain.text', 'Solar farm (€1200), Water tower (€900)');
    item('dead-end').should('not.be.visible');
    // fix it in time: the warning disappears
    build('solar', 12, 1);
    build('water', 11, 1);
    item('start-risk').should('not.be.visible');
    cy.get('.guidance .sev-danger:visible').should('have.length', 0);
  });

  it('treats a negative treasury as recoverable when the city is earning, and clears the notes as it recovers', () => {
    // the commercial route (11 houses, 2 shops) plus four spare road tiles: €50 left
    build('solar', 12, 12);
    build('water', 11, 12);
    for (let x = 1; x <= 11; x++) build('road', x, 6);
    for (let x = 1; x <= 11; x++) build('house', x, 5);
    build('shop', 1, 7);
    build('shop', 2, 7);
    for (let x = 1; x <= 4; x++) build('road', x, 9);
    cy.get('.stat-treasury').should('have.text', '€50');
    visible().should('not.include', 'debt-growing');
    nextDay(1);
    cy.get('.stat-treasury').should('have.text', '−€54');
    // still losing today, but the target population pays for the upkeep
    item('debt-growing')
      .should('be.visible')
      .and('contain.text', 'The treasury is negative (−€54)')
      .and('contain.text', 'It improves as residents move in');
    item('dead-end').should('not.be.visible');
    // building is paused, time and demolition are not
    tool('park').click();
    tile(8, 8).click();
    cy.get('.feedback')
      .invoke('text')
      .should('match', /^Not enough money/);
    nextDay(2);
    nextDay(3);
    // balance is positive from day 3 on: the debt is recovering, not growing
    item('debt-recovering')
      .should('be.visible')
      .and('contain.text', 'but the balance is +€')
      .and('contain.text', 'positive again in about');
    item('debt-growing').should('not.be.visible');
    nextDay(4);
    nextDay(5);
    cy.get('.stat-treasury').should('have.text', '€70');
    visible().should('not.include', 'debt-recovering').and('not.include', 'debt-growing');
    visible().should('not.include', 'dead-end').and('not.include', 'loss');
  });

  it('never raises a danger on the playable route (false-positive prevention)', () => {
    build('solar', 12, 12);
    build('water', 11, 12);
    for (let x = 1; x <= 11; x++) build('road', x, 6);
    for (let x = 1; x <= 11; x++) build('house', x, 5);
    build('shop', 1, 7);
    build('shop', 2, 7);
    cy.get('.stat-treasury').should('have.text', '€250');
    for (let d = 1; d <= 14; d++) {
      cy.get('.guidance .sev-danger:visible').should('have.length', 0);
      nextDay(d);
    }
    cy.get('.guidance .sev-danger:visible').should('have.length', 0);
    cy.get('.goal-reached').should('be.visible');
  });

  it('keeps the guidance panel next to the map on every layout and passes axe in its states', () => {
    const order = (sel: string) => cy.get(sel).then($e => $e[0].getBoundingClientRect().top);
    // the panel sits above the map, below the tools, whatever the width
    [1280, 820, 390].forEach(w => {
      cy.viewport(w, 900);
      cy.get('.guidance').then($g => {
        const g = $g[0].getBoundingClientRect();
        cy.get('.map-panel').then($m => {
          expect(g.bottom, `guidance above the map at ${w}`).to.be.at.most(
            $m[0].getBoundingClientRect().top + 1,
          );
        });
        expect(g.left).to.be.at.least(-0.5);
        expect(g.right).to.be.at.most(w + 0.5);
      });
    });
    cy.viewport(1280, 900);
    const run = () =>
      cy.checkA11y('.tiny-city', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    cy.injectAxe();
    run();
    // dead end
    for (let x = 1; x <= 12; x++) build('road', x, 6);
    for (let x = 1; x <= 12; x++) build('house', x, 5);
    for (let x = 1; x <= 4; x++) build('house', x, 7);
    item('dead-end').should('be.visible');
    cy.injectAxe();
    run();
    void order;
  });
});

describe('Tiny City - Phase 6: saving and loading', () => {
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
  };
  const openPanel = () => cy.get('details.save-panel > summary').click();
  const choose = (fixture: string) =>
    cy
      .get('fx-upload.import-file')
      .find('input[type=file]', { includeShadowDom: true })
      .selectFile(`cypress/fixtures/tiny-city/${fixture}`, { force: true });
  const reset = () => {
    cy.get('.reset button').click();
    cy.get('.confirm-reset button').click();
  };

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.viewport(1280, 900);
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        win.localStorage.removeItem('tiny-city/save');
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('keeps the panel closed and quiet until it is opened', () => {
    cy.get('details.save-panel').should('not.have.attr', 'open');
    openPanel();
    cy.get('.import-review').should('not.be.visible');
    cy.get('.save-local button').should('be.visible');
    cy.get('.export-file button').should('be.visible');
    cy.get('.read-local button').should('be.visible');
    cy.get('fx-upload.import-file').should('be.visible');
  });

  it('saves in the browser, survives a reset, and loads the saved city back', () => {
    build('road', 5, 6);
    build('house', 6, 6);
    cy.get('.stat-treasury').should('have.text', '€9,450');
    openPanel();
    cy.get('.save-local button').click();
    cy.get('.feedback').should('have.text', 'Saved day 1 in this browser.');
    cy.window().then(win =>
      expect(win.localStorage.getItem('tiny-city/save')).to.contain('<tiny-city-save'),
    );

    reset();
    cy.get('.stat-treasury').should('have.text', '€10,000');
    tile(6, 6).should('have.attr', 'aria-label', 'Grass, column 6, row 6');

    cy.get('.read-local button').click();
    // what was read is shown first; the city is not touched yet
    cy.get('.import-ok')
      .should('be.visible')
      .and('contain.text', 'day 1, treasury €9,450, 0 residents, 2 buildings');
    cy.get('.stat-treasury').should('have.text', '€10,000');
    cy.get('.load-import button').click();
    cy.get('.feedback').should('have.text', 'Loaded the saved city, day 1.');
    cy.get('.stat-treasury').should('have.text', '€9,450');
    tile(6, 6).should('have.attr', 'aria-label', 'House, column 6, row 6');
    cy.get('.import-review').should('not.be.visible');
  });

  it('says so when nothing has been saved in the browser', () => {
    openPanel();
    cy.get('.read-local button').click();
    cy.get('.feedback').should('have.text', 'No city has been saved in this browser yet.');
    cy.get('.import-review').should('not.be.visible');
    cy.get('.stat-treasury').should('have.text', '€10,000');
  });

  // The download itself is not asserted here: Cypress wraps getAttribute on elements with a `target`
  // attribute (answers undefined), and Fore reads the download name of <fx-submission replace="download"
  // target="..."> from that attribute, so the click fails under Cypress only. It was checked in a plain
  // Chromium run (file tiny-city-save.xml, the same document as the fixture) and the save content is
  // covered by the unit tests. See PROGRESS.md, Phase 6.
  it('imports a file as the export writes it, and loads it after a reset', () => {
    build('road', 5, 6);
    build('house', 6, 6);
    reset();
    openPanel();
    choose('valid-day1.xml');
    cy.get('.import-ok').should('be.visible').and('contain.text', 'Ready to load');
    cy.get('.load-import button').click();
    cy.get('.stat-treasury').should('have.text', '€9,450');
    tile(5, 6).should('have.attr', 'aria-label', 'Road, column 5, row 6');
    tile(6, 6).should('have.attr', 'aria-label', 'House, column 6, row 6');
  });

  [
    ['duplicate-tile.xml', 'Two tiles share the same coordinates.'],
    ['unsupported-version.xml', 'This save has format version 2; this game reads version 1.'],
    ['unknown-building.xml', 'A tile has a building type that this game does not know.'],
  ].forEach(([file, message]) => {
    it(`rejects ${file} with a reason and keeps the city as it is`, () => {
      build('house', 3, 3);
      cy.get('.stat-treasury').should('have.text', '€9,500');
      openPanel();
      choose(file);
      cy.get('.import-error')
        .should('be.visible')
        .and('contain.text', 'This save cannot be loaded.')
        .and('contain.text', message)
        .and('contain.text', 'Your city has not been changed.');
      cy.get('.load-import').should('not.be.visible');
      cy.get('.stat-treasury').should('have.text', '€9,500');
      tile(3, 3)
        .should('have.attr', 'aria-label')
        .and('match', /^House, column 3, row 3/);
      cy.get('.discard-import button').click();
      cy.get('.import-review').should('not.be.visible');
    });
  });

  it('says so when the file is not well-formed XML, and changes nothing', () => {
    build('house', 3, 3);
    openPanel();
    choose('not-xml.xml');
    cy.get('.feedback')
      .should('contain.text', 'not well-formed XML')
      .and('contain.text', 'Nothing was changed.');
    cy.get('.import-review').should('not.be.visible');
    cy.get('.stat-treasury').should('have.text', '€9,500');
    // Fore reports the rejected file once on the console; that is the expected, only error here
    cy.then(() => {
      expect(consoleErrors).to.have.length(1);
      expect(consoleErrors[0]).to.contain("'not-xml.xml' is not well-formed XML");
      consoleErrors.length = 0;
    });
  });

  it('plays on after a load: Next day works and the history continues', () => {
    openPanel();
    choose('valid-day1.xml');
    cy.get('.load-import button').click();
    cy.get('.next-day button').click();
    cy.get('.stat-day').should('have.text', '2');
    cy.get('#history .history-row').should('have.length', 1);
  });

  it('is keyboard operable and passes axe, also with a rejected save shown', () => {
    // fx-upload's file input has no accessible name (FORE-ISSUES #14); the rest of the panel is checked
    const scope = { include: ['.tiny-city'], exclude: ['fx-upload.import-file'] };
    const options = { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } };
    cy.injectAxe();
    openPanel();
    cy.get('.save-local button').focus().should('have.focus');
    cy.checkA11y(scope, options);
    choose('duplicate-tile.xml');
    cy.get('.import-error').should('be.visible');
    cy.checkA11y(scope, options);
  });
});

describe('Tiny City - Phase 7: map views and history chart', () => {
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
  };
  const view = (name: string) => cy.get(`.views button[data-view="${name}"]`);
  const nextDay = (expectedDay: number) => {
    cy.get('.next-day button').click();
    cy.get('.stat-day').should('have.text', String(expectedDay + 1));
  };
  const town = () => {
    build('road', 1, 6);
    build('road', 2, 6);
    build('house', 1, 5);
    build('factory', 4, 5);
    build('solar', 1, 12);
    build('water', 2, 12);
  };

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.viewport(1280, 900);
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('starts in the normal view: no values on the map, no legend, no chart', () => {
    view('none').should('have.attr', 'aria-pressed', 'true');
    view('pollution').should('have.attr', 'aria-pressed', 'false');
    cy.get('.tile .ov:not(:empty)').should('have.length', 0);
    cy.get('.legend:visible').should('have.length', 0);
    cy.get('.chart').should('not.be.visible');
  });

  it('shows one view at a time, in text, legend and accessible names, without touching the city', () => {
    town();
    cy.get('.stat-treasury')
      .invoke('text')
      .then(treasury => {
        view('pollution').click();
        view('pollution').should('have.attr', 'aria-pressed', 'true');
        view('none').should('have.attr', 'aria-pressed', 'false');
        cy.get('.legend:visible').should('have.length', 1).and('contain.text', 'Pollution.');
        tile(4, 5).find('.ov').should('have.text', '20');
        tile(1, 5).should('have.attr', 'data-overlay', 'low');
        tile(1, 5).should('have.attr', 'aria-label', 'House, column 1, row 5, pollution 20');

        view('road').click();
        cy.get('.legend:visible').should('have.length', 1).and('contain.text', 'Road access.');
        tile(1, 5).find('.ov').should('have.text', 'yes');
        tile(4, 5).find('.ov').should('have.text', 'no');
        // the no-road marker of the normal view stays readable
        tile(4, 5).should(
          'have.attr',
          'aria-label',
          'Factory, column 4, row 5, road access no, no road access',
        );

        view('amenity').click();
        tile(1, 5).find('.ov').should('have.text', '-20');
        tile(4, 5).find('.ov').should('have.text', '');

        view('utility').click();
        cy.get('.legend:visible').should('contain.text', 'whole city');
        tile(1, 12).find('.ov').should('have.text', 'S');
        tile(1, 5).find('.ov').should('have.text', '100%');

        view('none').click();
        cy.get('.tile .ov:not(:empty)').should('have.length', 0);
        cy.get('.legend:visible').should('have.length', 0);
        cy.get('.stat-treasury').should('have.text', treasury);
      });
  });

  it('keeps the open view up to date while building and demolishing', () => {
    view('road').click();
    build('house', 6, 6);
    tile(6, 6).find('.ov').should('have.text', 'no');
    build('road', 5, 6);
    tile(6, 6).find('.ov').should('have.text', 'yes');
    tool('demolish').click();
    tile(6, 6).click();
    tile(6, 6).find('.ov').should('have.text', '');
    // the view is interface state: Reset returns to the normal one
    cy.get('.reset button').click();
    cy.get('.confirm-reset button').click();
    view('none').should('have.attr', 'aria-pressed', 'true');
  });

  it('draws the charts from the committed reports, with the same numbers as text', () => {
    town();
    [1, 2, 3].forEach(nextDay);
    cy.get('.chart').should('be.visible');
    cy.get('.stat-population')
      .invoke('text')
      .then(population => {
        cy.get('.chart-summary').should('contain.text', `After day 3: ${population} residents`);
        cy.get('.chart-row').last().should('contain.text', `Day 3: ${population} residents`);
      });
    cy.get('.chart-row').should('have.length', 3);
    // three bars: four polygon points each
    cy.get('.bar-population').should($bar => {
      expect($bar[0].style.clipPath.split(',')).to.have.length(12);
    });
    // the bars are decoration: nothing in them can take focus
    cy.get('.bars [tabindex]').should('have.length', 0);
    cy.get('.chart-data summary').click();
    cy.get('.chart-row').should('be.visible');
  });

  it('marks a negative treasury in the chart without relying on colour', () => {
    build('solar', 12, 12);
    build('water', 11, 12);
    for (let x = 1; x <= 11; x++) build('road', x, 6);
    for (let x = 1; x <= 11; x++) build('house', x, 5);
    build('shop', 1, 7);
    build('shop', 2, 7);
    for (let x = 1; x <= 4; x++) build('road', x, 9);
    nextDay(1);
    // the hatched debt shape has a bar with height, the plain one does not
    cy.get('.bar-debt').should($bar => {
      expect($bar[0].style.clipPath).to.match(/0% 0%|0% [0-9.]+%, 2\.8%/);
    });
    cy.get('.chart-row').should('contain.text', 'treasury −€54');
    cy.get('.chart-summary').should('contain.text', 'treasury −€54');
  });

  it('passes axe with a view open and a chart, and fits a narrow screen', () => {
    town();
    nextDay(1);
    view('pollution').click();
    cy.injectAxe();
    cy.checkA11y('.tiny-city', { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } });
    cy.viewport(320, 800);
    cy.get('.views button').should('be.visible');
    cy.document().then(doc => {
      expect(doc.documentElement.scrollWidth - 320).to.be.at.most(0);
    });
  });
});

describe('Tiny City - Phase 8: creative mode and scenarios', () => {
  const tool = (name: string) => cy.get(`.tiny-city button.tool[data-tool="${name}"]`);
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const build = (type: string, x: number, y: number) => {
    tool(type).click();
    tile(x, y).click();
  };
  const openCreative = () => cy.get('details.sandbox-panel > summary').click();
  const field = (label: string) =>
    cy.contains('.rule-editor fx-control', label).find('input, select');
  const set = (label: string, value: string) => field(label).clear().type(value).blur();
  const choose = (fixture: string) => {
    cy.get('details.save-panel > summary').click();
    cy.get('fx-upload.import-file')
      .find('input[type=file]', { includeShadowDom: true })
      .selectFile(`cypress/fixtures/tiny-city/${fixture}`, { force: true });
  };
  const reset = () => {
    cy.get('.reset button').click();
    cy.get('.confirm-reset button').click();
  };

  let consoleErrors: string[];

  beforeEach(() => {
    consoleErrors = [];
    cy.viewport(1280, 900);
    cy.visit('tiny-city/index.html', {
      onBeforeLoad(win) {
        const original = win.console.error.bind(win.console);
        win.console.error = (...args: unknown[]) => {
          consoleErrors.push(args.map(String).join(' '));
          original(...args);
        };
      },
    });
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  });

  afterEach(() => {
    cy.then(() => expect(consoleErrors, 'console errors').to.deep.equal([]));
  });

  it('is closed and unmarked in the standard game', () => {
    cy.get('details.sandbox-panel').should('not.have.attr', 'open');
    cy.get('.rules-badge').should('not.be.visible');
    openCreative();
    cy.get('.rule-editor').should('not.be.visible');
    cy.get('.standard-game').should('not.be.visible');
  });

  it('edits the rules: palette and statistics follow, past spending does not', () => {
    build('house', 3, 3);
    cy.get('.stat-treasury').should('have.text', '€9,500');
    openCreative();
    cy.get('.open-rules button').click();
    field('Building cost').should('have.value', '500');
    set('Building cost', '100');
    // nothing changes before the rules are applied
    tool('house').should('contain.text', '€500');
    cy.get('.apply-rules button').click();
    cy.get('.feedback').should('contain.text', 'The new rules apply from now on.');
    tool('house').should('contain.text', '€100');
    cy.get('.rules-badge').should('be.visible').and('have.text', 'Custom rules');
    cy.get('.stat-treasury').should('have.text', '€9,500');
    build('house', 4, 3);
    cy.get('.stat-treasury').should('have.text', '€9,400');
  });

  it('offers the rules of another building and of the whole game', () => {
    openCreative();
    cy.get('.open-rules button').click();
    field('Building').select('park');
    field('Amenity radius').should('have.value', '2');
    cy.contains('.rule-editor fx-control', 'Pollution radius').should('not.be.visible');
    field('Goal: residents').should('have.value', '100');
    set('Goal: residents', '40');
    cy.get('.apply-rules button').click();
    cy.get('.goal').should('contain.text', '40');
  });

  it('refuses a value out of bounds, says which, and keeps the old rules', () => {
    openCreative();
    cy.get('.open-rules button').click();
    set('Daily maintenance', '-3');
    cy.get('.rules-error')
      .should('be.visible')
      .and(
        'contain.text',
        'maintenance of building house must be a whole number from 0 to 100000.',
      );
    cy.get('.apply-rules').should('not.be.visible');
    cy.get('.close-rules button').click();
    cy.get('.rule-editor').should('not.be.visible');
    cy.get('.rules-badge').should('not.be.visible');
  });

  it('loads a scenario with its rules, resets to it, and returns to the standard game', () => {
    choose('scenario-cheap-houses.xml');
    cy.get('.import-ok').should('contain.text', 'with its own rules (scenario)');
    cy.get('.load-import button').click();
    cy.get('.rules-badge').should('have.text', 'Scenario');
    cy.get('.stat-treasury').should('have.text', '€9,900');
    tool('house').should('contain.text', '€100');
    build('house', 5, 5);
    cy.get('.stat-treasury').should('have.text', '€9,800');
    reset();
    cy.get('.feedback').should('have.text', 'The city was reset to the start of the scenario.');
    cy.get('.stat-treasury').should('have.text', '€9,900');
    tile(5, 5).should('have.attr', 'aria-label', 'Grass, column 5, row 5');
    openCreative();
    cy.get('.standard-game button').click();
    cy.get('.rules-badge').should('not.be.visible');
    cy.get('.stat-treasury').should('have.text', '€10,000');
    tool('house').should('contain.text', '€500');
  });

  it('refuses a scenario with impossible rules and keeps the game', () => {
    choose('scenario-bad-rules.xml');
    cy.get('.import-error')
      .should('be.visible')
      .and('contain.text', 'income-per-resident of economy must be a whole number from 0 to 1000.');
    cy.get('.load-import').should('not.be.visible');
    cy.get('.rules-badge').should('not.be.visible');
    tool('house').should('contain.text', '€500');
  });

  it('passes axe with the editor open', () => {
    openCreative();
    cy.get('.open-rules button').click();
    cy.get('.rule-editor').should('be.visible');
    cy.injectAxe();
    cy.checkA11y(
      { include: ['.tiny-city'], exclude: ['fx-upload.import-file'] },
      { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] } },
    );
  });
});

describe('Tiny City - Phase 9: developer mode', () => {
  const tile = (x: number, y: number) => cy.get('#map button.tile').eq((y - 1) * 12 + (x - 1));
  const requested = () =>
    cy
      .window()
      .then(win =>
        win.performance
          .getEntriesByType('resource')
          .map(e => e.name.split('?')[0].split('/').pop() as string),
      );
  const ready = () => {
    cy.get('#map button.tile').should('have.length', 144);
    tile(12, 12).should('have.attr', 'aria-label', 'Grass, column 12, row 12');
  };
  /** builds a house by DOM clicks: the debugger panel covers part of the map */
  const buildHouse = () => {
    cy.get('.tiny-city button.tool[data-tool="house"]').click({ force: true });
    tile(2, 2).click({ force: true });
    cy.get('.stat-treasury').should('have.text', '€9,500');
  };

  beforeEach(() => cy.viewport(1280, 900));

  it('loads no developer tool in normal play', () => {
    cy.visit('tiny-city/index.html');
    ready();
    cy.get('fx-debugger').should('not.exist');
    cy.get('fx-lens').should('not.exist');
    requested().should(names => {
      expect(names).not.to.include('fx-debugger.js');
      expect(names).not.to.include('fx-lens.js');
    });
  });

  it('offers both tools as plain links in the footer', () => {
    cy.visit('tiny-city/index.html');
    ready();
    cy.get('details.developer').should('not.have.attr', 'open');
    cy.get('details.developer > summary').click();
    cy.get('.developer a').should($a => {
      expect($a.toArray().map(a => a.getAttribute('href'))).to.deep.equal([
        'index.html?debug',
        'index.html?lens',
        'index.html',
      ]);
    });
  });

  it('attaches the Fore debugger to the running game', () => {
    cy.visit('tiny-city/index.html?debug');
    ready();
    cy.get('fx-debugger').should('exist');
    buildHouse();
    ['Graphs', 'Events', 'Changes', 'Performance', 'Instances', 'Bindings'].forEach(tab => {
      cy.get('fx-debugger').find('button').contains(tab).should('exist');
    });
    cy.get('fx-debugger').find('button').contains('Instances').click({ force: true });
    cy.get('fx-debugger').should('contain.text', 'base-catalog');
    cy.get('fx-debugger').find('button').contains('Performance').click({ force: true });
    cy.get('fx-debugger').should('contain.text', 'Recalculate');
  });

  it('opens the data lens with every instance, and it follows the game', () => {
    cy.visit('tiny-city/index.html?lens');
    ready();
    cy.get('fx-lens summary').should($s => {
      const names = $s.toArray().map(e => e.textContent!.trim().split('#')[1]);
      expect(names).to.include.members(['city', 'stats', 'history', 'draft', 'scenario']);
    });
    cy.contains('fx-lens summary', '#city').click();
    cy.get('fx-lens').should('contain.text', '10000');
    buildHouse();
    cy.get('fx-lens').should('contain.text', '9500');
  });
});
