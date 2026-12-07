const confirmation = 'Jika email tersebut terdaftar, tautan reset password akan dikirim.';

describe('Room Sense - Forgot Password', () => {
    it('TC-EP-FPT-01 | Peminjam meminta tautan reset dengan email terdaftar dan pesan reset diterima di mailbox uji.', () => {
        cy.task('seed', 'base').then(({ user }) => {
            cy.task('mailbox').should('be.empty');
            cy.task('inspect').its('resetCount').should('equal', 0);
            cy.visit('/forgot-password');
            cy.intercept('POST', '/forgot-password').as('reset');
            cy.get('#email').type(user.email);
            cy.get('form[action$="/forgot-password"] button[type=submit]').click();
            cy.wait('@reset').its('response.statusCode').should('equal', 302);
            cy.contains('[role=status]', confirmation).should('be.visible');
            cy.task('inspect').its('resetCount').should('equal', 1);
            cy.task('received', { recipient: user.email, kind: 'password-reset' }).should('have.length', 1)
                .then(([record]) => cy.writeFile(`${Cypress.config('screenshotsFolder')}/TC-EP-FPT-01-mail.json`, record));
        });
    });

    it('TC-EP-FPT-05 | Peminjam memasukkan email tidak valid dan browser mencegah permintaan reset.', () => {
        cy.task('seed', 'base');
        cy.visit('/forgot-password');
        cy.intercept('POST', '/forgot-password').as('reset');
        const invalid = cy.stub().as('formatInvalid');
        cy.get('#email').type('bukan-email').then(($email) => {
            $email[0].addEventListener('invalid', invalid);
        });
        cy.get('form[action$="/forgot-password"] button[type=submit]').click();
        cy.get('@formatInvalid').should('have.been.calledOnce');
        cy.get('#email').should(($email) => expect($email[0].validity.typeMismatch).to.equal(true));
        cy.get('@reset.all').should('have.length', 0);
        cy.contains(confirmation).should('not.exist');
        cy.task('inspect').its('resetCount').should('equal', 0);
        cy.task('mailbox').should('be.empty');
    });
});
