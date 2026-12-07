const rows = 'main [data-notification-row]';
const badge = 'main [data-unread-count]';

function openNotifications(user) {
    cy.borrowerLogin(user);
    cy.location('pathname').should('equal', '/dashboard');
    cy.visit('/notifications');
}

function filter(category) {
    cy.get(`main a[href$="filter=${category}"]`).click();
    cy.location('search').should('equal', `?filter=${category}`);
}

describe('Room Sense - Notification Management', () => {
    it('TC-EP-NOT-02 | Peminjam memilih Unread dan hanya melihat notifikasi miliknya yang belum dibaca.', () => {
        cy.task('seed', 'mixed').then(({ user }) => {
            openNotifications(user);
            cy.get(rows).should('have.length', 2);
            filter('unread');
            cy.get(rows).should('have.length', 1).and('contain.text', 'QA NOT UNREAD');
            cy.contains(rows, 'QA NOT READ').should('not.exist');
            cy.contains(rows, 'QA NOT FOREIGN').should('not.exist');
        });
    });

    it('TC-EP-NOT-04 | Peminjam tanpa notifikasi belum dibaca memilih Unread dan melihat keadaan kosong.', () => {
        cy.task('seed', 'read-only').then(({ user }) => {
            openNotifications(user);
            cy.get(rows).should('have.length', 1).and('contain.text', 'QA NOT READ');
            filter('unread');
            cy.contains('main h3', 'No notifications').should('be.visible');
            cy.get(rows).should('not.exist');
        });
    });

    it('TC-EP-NOT-05 | Peminjam membuka detail notifikasi miliknya dan notifikasi berpindah ke Read.', () => {
        cy.task('seed', 'mixed').then(({ user, notification, bookingId }) => {
            openNotifications(user);
            cy.get(badge).should('be.visible').and('have.text', '1');
            cy.intercept('POST', `/notifications/${notification.id}/open`).as('openNotification');
            cy.get(`[data-notification-row="${notification.id}"] [data-notification-detail]`).click();
            cy.wait('@openNotification').its('response.statusCode').should('equal', 200);
            cy.get('#notification-detail-modal[open]').should('be.visible').within(() => {
                cy.contains('h2', 'QA NOT UNREAD').should('be.visible');
                cy.contains(`Booking approved · ${notification.when}`).should('be.visible');
                cy.contains('p', notification.message).should('be.visible');
                cy.contains('a', 'View Booking').should('be.visible').and('have.attr', 'href')
                    .and('include', `/dashboard?booking=${bookingId}`);
            });
            cy.screenshot('TC-EP-NOT-05-modal', { capture: 'viewport' });
            cy.get('[data-close-notification]').click();
            cy.get(badge).should('not.be.visible').and('have.text', '0');
            filter('unread');
            cy.contains('main h3', 'No notifications').should('be.visible');
            cy.get(rows).should('not.exist');
            filter('read');
            cy.get(rows).should('have.length', 2);
            cy.contains(rows, 'QA NOT UNREAD').should('be.visible');
        });
    });
});
