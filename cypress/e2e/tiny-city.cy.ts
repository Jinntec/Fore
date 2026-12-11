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
      .and('have.attr', 'aria-label', 'House, column 3, row 3')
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
    [1, 2, 3, 4, 5].forEach(x => tile(x, 1).click());
    value('city', 'treasury').should('equal', '0');
    treasuryText().should('have.text', '€0');

    citySnapshot().then(before => {
      tile(6, 1).click();
      feedback().should(
        'have.text',
        'Not enough money: a factory costs €2000, the treasury holds €0.',
      );
      citySnapshot().should('equal', before);
      tileType(6, 1).should('equal', 'grass');
      tile(6, 1).should('have.attr', 'data-type', 'grass');
    });
    // a cheaper building is still refused at €0
    tool('road').click();
    tile(6, 1).click();
    tileType(6, 1).should('equal', 'grass');
    value('city', 'treasury').should('equal', '0');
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

    // house -> shop, factory, road, park, solar, water -> first tile
    for (let i = 0; i < 7; i++) cy.press(Cypress.Keyboard.Keys.TAB);
    cy.focused().should('have.attr', 'aria-label', 'Grass, column 1, row 1');
    // the repeat item itself is not a second tab stop
    cy.press(Cypress.Keyboard.Keys.TAB);
    cy.focused().should('have.attr', 'aria-label', 'Grass, column 2, row 1');
    cy.focused().type('{enter}');

    tileType(2, 1).should('equal', 'house');
    value('city', 'treasury').should('equal', '9500');
    // the focused tile is updated in place: focus stays on it
    cy.focused().should('have.attr', 'aria-label', 'House, column 2, row 1');
  });

  it('announces outcomes in a polite live region', () => {
    feedback().should('have.attr', 'role', 'status').and('have.attr', 'aria-live', 'polite');
    tool('road').click();
    feedback().should('contain.text', 'Road selected');
  });

  it('keeps the city when the reset is cancelled', () => {
    tool('house').click();
    tile(3, 3).click();
    cy.on('window:confirm', () => false);
    cy.get('.reset button').click();
    tileType(3, 3).should('equal', 'house');
    value('city', 'treasury').should('equal', '9500');
  });

  it('resets to the initial scenario after confirmation', () => {
    citySnapshot().then(initial => {
      tool('house').click();
      tile(3, 3).click();
      tool('demolish').click();
      value('city', 'treasury').should('equal', '9500');

      cy.on('window:confirm', () => true);
      cy.get('.reset button').click();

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
    stat('installed-jobs').should('equal', '50');
    stat('expenses').should('equal', '64');
    shown('stat-installed-housing').should('have.text', '10');
    shown('stat-installed-jobs').should('have.text', '50');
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
    city('treasury').should('equal', String(10000 - 500 - 800 - 2000 - 50 - 300 - 1200 - 900));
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
    cy.on('window:confirm', () => true);
    cy.get('.reset button').click();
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
  const warning = (name: string) => cy.get(`.statistics .warning-${name}`);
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
    shown('road').and('have.text', '1 building has no road next to it and does not operate.');
    shown('energy').and('have.text', 'Energy shortage: 0 of 2 units supplied.');
    shown('water').and('have.text', 'Water shortage: 0 of 3 units supplied.');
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
