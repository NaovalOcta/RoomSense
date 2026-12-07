import './commands.js';

Cypress.Screenshot.defaults({ blackout: ['input[type=password]'] });

afterEach(function () {
    const test = this.currentTest;
    if (test.state === 'passed') {
        cy.screenshot(test.title.split(' | ')[0], { capture: 'viewport' });
    }
});
