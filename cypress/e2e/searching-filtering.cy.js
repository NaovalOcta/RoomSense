function openCatalog(user) {
    cy.borrowerLogin(user);
    cy.location('pathname').should('equal', '/dashboard');
    cy.visit('/rooms');
}

function submitFilter() {
    cy.get('#room-search-form button[type=submit]').click();
}

function roomResults(expected, excluded) {
    for (const room of expected) cy.contains('main h3', room.name).should('be.visible');
    for (const room of excluded) cy.contains('main h3', room.name).should('not.exist');
}

describe('Room Sense - Searching & Filter', () => {
    it('TC-BVA-SRC-02 | Peminjam mencari dengan kata kunci a dan melihat ruangan aktif yang cocok.', () => {
        cy.task('seed', 'base').then(({ user, rooms }) => {
            openCatalog(user);
            cy.get('select[name=capacity]').should('have.value', '');
            cy.get('#room-search').type('a');
            submitFilter();
            cy.location('search').should('include', 'search=a');
            roomResults([rooms.small, rooms.exact, rooms.large], [rooms.noMatch, rooms.inactive]);
        });
    });

    it('TC-AUTO-SRC-01 | Peminjam memilih kapasitas 20+ dan melihat ruangan aktif berkapasitas minimal 20.', () => {
        cy.task('seed', 'base').then(({ user, rooms }) => {
            openCatalog(user);
            cy.get('#room-search').should('have.value', '');
            cy.get('select[name=capacity]').select('20');
            submitFilter();
            cy.location('search').should('include', 'capacity=20');
            roomResults([rooms.exact, rooms.large], [rooms.small, rooms.noMatch, rooms.inactive]);
        });
    });

    it('TC-EP-SRC-04 | Peminjam mencari kata kunci yang tidak cocok dan melihat keadaan hasil kosong.', () => {
        cy.task('seed', 'base').then(({ user, rooms }) => {
            openCatalog(user);
            const keyword = 'zz_test_ruangan_tidak_ada_2026';
            cy.get('select[name=capacity]').should('have.value', '');
            cy.get('#room-search').type(keyword);
            submitFilter();
            cy.location('search').should('include', `search=${keyword}`);
            cy.contains('main h3', 'No rooms found').should('be.visible');
            roomResults([], Object.values(rooms));
        });
    });
});
