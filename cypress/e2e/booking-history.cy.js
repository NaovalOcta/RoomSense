describe('Room Sense - Booking History', () => {
    it('TC-EP-HIS-02 | Peminjam membuka dashboard dan melihat riwayat miliknya dari booking terbaru.', () => {
        cy.task('seed', 'history').then(({ user, rooms, historyDate }) => {
            cy.task('inspect').its('bookings').should('have.length', 3);
            cy.borrowerLogin(user);
            cy.location('pathname').should('equal', '/dashboard');
            cy.get('main table tbody tr').should('have.length', 2).then(($rows) => {
                const [latest, oldest] = [...$rows].map((row) => row.textContent);
                for (const row of [latest, oldest]) {
                    expect(row).to.include(rooms.exact.name).and.include(historyDate);
                }
                expect(latest).to.include('QA Riwayat Terbaru').and.include('Pending').and.include('2:00 PM – 3:00 PM');
                expect(oldest).to.include('QA Riwayat Lama').and.include('Approved').and.include('12:00 PM – 1:00 PM')
                    .and.include('QA Catatan Keputusan');
            });
            cy.contains('main', 'QA Riwayat Asing').should('not.exist');
            cy.get('main a[href*="page=2"]').should('not.exist');
        });
    });

    it('TC-AUTO-HIS-01 | Peminjam membatalkan booking Pending miliknya dan status berubah menjadi Cancelled.', () => {
        cy.task('seed', 'cancel').then(({ user, bookingId }) => {
            cy.borrowerLogin(user);
            cy.location('pathname').should('equal', '/dashboard');
            cy.contains('tbody tr', 'QA Batalkan Pending').should('contain.text', 'Pending');
            const confirmation = cy.stub().returns(true).as('cancelConfirmation');
            cy.on('window:confirm', confirmation);
            cy.get(`#cancel-form-${bookingId} button`).click();
            cy.get('@cancelConfirmation').should('have.been.calledOnce').and('have.been.calledWithMatch', /Cancel this booking request/);
            cy.contains('tbody tr', 'QA Batalkan Pending').should('contain.text', 'Cancelled');
            cy.task('inspect').its('bookings').should('have.length', 1).then(([booking]) => {
                expect(booking).to.include({ id: bookingId, status: 'cancelled', cancelled_by: user.id, cancelled_at: true });
            });
        });
    });
});
