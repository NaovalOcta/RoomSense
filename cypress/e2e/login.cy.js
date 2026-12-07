describe('Room Sense - Login', () => {
    it('TC-EP-LGN-01 | Peminjam masuk dengan kredensial benar dan mencapai dashboard miliknya.', () => {
        cy.task('seed', 'base').then(({ user }) => {
            cy.borrowerLogin(user);
            cy.location('pathname').should('equal', '/dashboard');
            cy.contains('main h1', 'Peminjaman Saya').should('be.visible');
            cy.visit('/profile');
            cy.get('#name').should('have.value', user.name);
            cy.visit('/dashboard');
            cy.contains('main h1', 'Peminjaman Saya').should('be.visible');
        });
    });

    it('TC-EP-LGN-02 | Peminjam memasukkan password salah dan tetap ditolak dari dashboard.', () => {
        cy.task('seed', 'base').then(({ user }) => {
            cy.borrowerLogin(user, true);
            cy.contains('The provided credentials do not match our records.').should('be.visible');
            cy.screenshot('TC-EP-LGN-02-penolakan', { capture: 'viewport' });
            cy.request({ url: '/dashboard', followRedirect: false }).then(({ status, headers }) => {
                expect(status).to.equal(302);
                expect(new URL(headers.location, Cypress.config('baseUrl')).pathname).to.equal('/');
            });
            cy.visit('/dashboard');
            cy.location('pathname').should('equal', '/');
            cy.get('form[action$="/login"]').should('be.visible');
        });
    });
});
