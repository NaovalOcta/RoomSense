import { nameOfLength } from '../support/names.js';

function openProfile(user) {
    cy.borrowerLogin(user);
    cy.location('pathname').should('equal', '/dashboard');
    cy.get('a[aria-label="Profile Settings"]').click();
    cy.location('pathname').should('equal', '/profile');
    cy.get('#name').should('have.value', user.name);
    cy.get('#phone').should('have.value', user.phone);
}

describe('Room Sense - Profile Management', () => {
    it('TC-EP-PRO-01 | Peminjam menyimpan nama 15 karakter dan melihat nama tersebut setelah muat ulang.', () => {
        cy.task('seed', 'base').then(({ user }) => {
            openProfile(user);
            const name = nameOfLength(15);
            expect(name).to.have.length(15).and.match(/^[A-Za-z]+$/);
            cy.get('#name').clear().type(name);
            cy.contains('button', 'Save profile').click();
            cy.contains('Informasi profil berhasil diperbarui.').should('be.visible');
            cy.reload();
            cy.get('#name').should('have.value', name);
            cy.get('#phone').should('have.value', user.phone);
            cy.task('inspect').its('borrower').should('deep.equal', { id: user.id, name, phone: user.phone });
        });
    });

    it('TC-EP-PRO-03 | Peminjam mencoba menyimpan nama kosong dan nama profil awal tetap tersimpan.', () => {
        cy.task('seed', 'base').then(({ user }) => {
            openProfile(user);
            cy.intercept('POST', '/profile').as('profileSave');
            const invalid = cy.stub().as('missingName');
            cy.get('#name').clear().then(($name) => $name[0].addEventListener('invalid', invalid));
            cy.contains('button', 'Save profile').click();
            cy.get('@missingName').should('have.been.calledOnce');
            cy.get('#name').should(($name) => expect($name[0].validity.valueMissing).to.equal(true));
            cy.get('@profileSave.all').should('have.length', 0);
            cy.screenshot('TC-EP-PRO-03-validasi', { capture: 'viewport' });
            cy.reload();
            cy.get('#name').should('have.value', user.name);
            cy.get('#phone').should('have.value', user.phone);
            cy.task('inspect').its('borrower').should('deep.equal', { id: user.id, name: user.name, phone: user.phone });
        });
    });
});
