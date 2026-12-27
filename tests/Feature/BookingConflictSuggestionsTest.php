<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Room;
use App\Models\User;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class BookingConflictSuggestionsTest extends TestCase
{
    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** Regression for TC-AUTO-BKG-01: the page after a rejected booking must render. */
    public function test_approved_conflict_page_renders_alternatives_after_session_reload(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-11-02 08:00:00', 'Asia/Jakarta'));
        $user = User::factory()->create();
        $room = Room::create(['name' => 'Requested room', 'capacity' => 20, 'is_active' => true]);
        $alternative = Room::create(['name' => 'Alternative room', 'capacity' => 35, 'building' => 'Timur', 'is_active' => true]);
        Booking::create(['user_id' => $user->id, 'room_id' => $room->id, 'start_time' => '2026-11-03 01:00:00', 'end_time' => '2026-11-03 02:00:00', 'status' => 'approved']);

        $this->actingAs($user)->from('/book')
            ->post(route('bookings.store'), ['room_id' => $room->id, 'date' => '2026-11-03', 'start_time' => '08:00', 'end_time' => '09:00'])
            ->assertRedirect('/book');

        // Drop the in-memory session so the next request reads the serialized copy, as a browser would.
        $session = app('session')->driver();
        $id = $session->getId();
        $session->flush();

        $this->withCookie(config('session.cookie'), $id)->get('/book')
            ->assertOk()
            ->assertSee('This room is already booked and approved')
            ->assertSee('Available Alternatives')
            ->assertSee('Alternative room')
            ->assertSee('35 seats')
            ->assertSee('Timur')
            ->assertSee("getElementById('room_id').value = '{$alternative->id}'", false);
    }
}
