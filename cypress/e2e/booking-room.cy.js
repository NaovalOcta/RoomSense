function fillBooking({ user, rooms, date }, start, end, purpose) {
    cy.borrowerLogin(user);
    cy.location('pathname').should('equal', '/dashboard');
    cy.visit('/book');
    cy.intercept({ method: 'GET', pathname: `/api/rooms/${rooms.exact.id}/schedule`, query: { date } }).as('schedule');
    cy.intercept('POST', '/book').as('booking');
    cy.get('#date').type(date).should('have.value', date);
    cy.get('#room_id').select(String(rooms.exact.id));
    cy.wait('@schedule').its('response.statusCode').should('equal', 200);
    cy.get('#start_time').type(start).should('have.value', start);
    cy.get('#end_time').type(end).should('have.value', end);
    cy.get('#purpose').type(purpose);
}

function assertPending(fixture, end, purpose) {
    cy.get('#booking-form button[type=submit]').click();
    cy.wait('@booking').its('response.statusCode').should('equal', 302);
    cy.location('pathname').should('equal', '/dashboard');
    cy.contains('tbody tr', purpose).should('contain.text', fixture.rooms.exact.name).and('contain.text', 'Pending');
    cy.task('inspect').its('bookings').should('have.length', 1).then(([booking]) => {
        expect(booking).to.include({
            room_id: fixture.rooms.exact.id, user_id: fixture.user.id, purpose, status: 'pending',
            start: `${fixture.date} 14:00`, end: `${fixture.date} ${end}`,
        });
    });
}

describe('Room Sense - Booking Room', () => {
    it('TC-BVA-BKG-03 | Peminjam mengajukan booking pada D+7 selama 120 menit dan mendapat status Pending.', () => {
        cy.task('seed', 'base').then((fixture) => {
            const purpose = 'QA Booking D+7';
            fillBooking(fixture, '14:00', '16:00', purpose);
            assertPending(fixture, '16:00', purpose);
        });
    });

    it('TC-BVA-BKG-06 | Peminjam mengajukan booking selama 30 menit dan mendapat status Pending.', () => {
        cy.task('seed', 'base').then((fixture) => {
            const purpose = 'QA Booking Minimum';
            fillBooking(fixture, '14:00', '14:30', purpose);
            assertPending(fixture, '14:30', purpose);
        });
    });

    it('TC-EP-BKG-08 | Peminjam mencoba booking 25 menit dan pengajuan tidak dibuat.', () => {
        cy.task('seed', 'base').then((fixture) => {
            fillBooking(fixture, '14:00', '14:25', 'QA Booking 25 Menit');
            const alert = cy.stub().as('durationAlert');
            cy.on('window:alert', alert);
            cy.get('#booking-form button[type=submit]').click();
            cy.get('@durationAlert').should('have.been.calledOnce').and('have.been.calledWithMatch', /durasi 30.240 menit/);
            cy.get('@booking.all').should('have.length', 0);
            cy.location('pathname').should('equal', '/book');
            cy.task('inspect').its('bookings').should('be.empty');
            cy.get('@durationAlert').then((received) => cy.writeFile(
                `${Cypress.config('screenshotsFolder')}/TC-EP-BKG-08-validasi.json`,
                { alert: received.firstCall.args[0], transaction: 'Tidak ada POST /book' },
            ));
        });
    });

    it('TC-AUTO-BKG-01 | Peminjam mencoba booking yang bertabrakan dengan jadwal Approved dan pengajuan ditolak.', () => {
        cy.task('seed', 'conflict').then((fixture) => {
            fillBooking(fixture, '15:00', '16:30', 'QA Booking Bertabrakan');
            cy.get('#desk-status-text').should('contain.text', 'Slot tidak tersedia');
            cy.get('#booking-form button[type=submit]').click();
            cy.wait('@booking').its('response.statusCode').should('equal', 302);
            cy.location('pathname').should('equal', '/book');
            cy.task('inspect').its('bookings').should('have.length', 1).then(([booking]) => {
                expect(booking).to.include({
                    id: fixture.bookingId, room_id: fixture.rooms.exact.id, status: 'approved',
                    start: `${fixture.date} 14:00`, end: `${fixture.date} 16:00`,
                });
            });
            cy.contains('This room is already booked and approved').should('be.visible');
        });
    });
});
