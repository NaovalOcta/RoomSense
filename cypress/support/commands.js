Cypress.Commands.add('borrowerLogin', (user, invalidPassword = false) => {
    cy.visit('/login');
    cy.get('form[action$="/login"]').within(() => {
        cy.get('input[name=email]').type(user.email);
        cy.env(['fixturePassword']).then(({ fixturePassword }) => {
            cy.get('input[name=password]').type(invalidPassword ? 'Wrong-QA!9' : fixturePassword, { log: false });
        });
        cy.get('button[type=submit]').click();
    });
});
