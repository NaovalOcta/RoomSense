import { nameOfLength } from '../support/names.js';

function submitRegistration(email, length) {
    const name = nameOfLength(length);
    expect(name).to.have.length(length).and.match(/^[A-Za-z]+$/);
    cy.visit('/register');
    cy.intercept('POST', '/register').as('registration');
    cy.get('#registerForm').within(() => {
        cy.get('input[name=name]').type(name, { delay: 0 }).should('have.value', name);
        cy.get('input[name=email]').type(email);
        cy.env(['fixturePassword']).then(({ fixturePassword }) => {
            cy.get('input[name=password]').type(fixturePassword, { log: false });
            cy.get('input[name=password_confirmation]').type(fixturePassword, { log: false });
        });
        cy.get('button[type=submit]').click();
    });
    cy.wait('@registration', { log: false }).then(({ request, response }) => {
        expect(new URLSearchParams(request.body).get('name')).to.equal(name);
        expect(response.statusCode).to.equal(302);
    });
    return name;
}

describe('Room Sense - Register', () => {
    it('TC-BVA-REG-05 | Calon peminjam mendaftar dengan nama 255 karakter dan menerima pemberitahuan verifikasi.', () => {
        cy.task('seed', 'base').then(({ registerEmail }) => {
            const name = submitRegistration(registerEmail, 255);
            cy.location('pathname').should('equal', '/email/verify');
            cy.contains('h1', 'Verifikasi email Anda').should('be.visible');
            cy.task('inspect').its('registered').should('deep.equal', { name, email_verified_at: null, is_admin: false });
            cy.task('received', { recipient: registerEmail, kind: 'email-verification' }).should('not.be.empty')
                .then((records) => cy.writeFile(`${Cypress.config('screenshotsFolder')}/TC-BVA-REG-05-mail.json`, records));
        });
    });

    it('TC-EP-REG-03 | Calon peminjam mengirim nama 256 karakter dan pendaftaran ditolak.', () => {
        cy.task('seed', 'base').then(({ registerEmail }) => {
            submitRegistration(registerEmail, 256);
            cy.location('pathname').should('equal', '/register');
            cy.contains(/name.*255/i).should('be.visible');
            cy.task('inspect').its('registered').should('be.null');
            cy.task('mailbox').should('be.empty');
        });
    });
});
