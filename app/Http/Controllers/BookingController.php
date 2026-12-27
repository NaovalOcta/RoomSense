<?php

namespace App\Http\Controllers;

use App\Events\RealtimeNotificationEvent;
use App\Models\Booking;
use App\Models\Room;
use App\Models\User;
use App\Notifications\AdminNewBookingNotification;
use App\Notifications\BookingCancelledNotification;
use App\Notifications\BookingSubmittedNotification;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Carbon;
use Illuminate\Validation\ValidationException;
use Illuminate\View\View;

class BookingController extends Controller
{
    /**
     * Show the user's dashboard — their list of bookings.
     */
    public function index(Request $request): View
    {
        /** @var User $user */
        $user = Auth::user();

        $query = $user->bookings();
        if ($request->filled('booking')) {
            $input = $request->validate(['booking' => ['integer', 'min:1']]);
            $booking = $user->bookings()->findOrFail($input['booking']);
            $query->whereKey($booking->id);
        }

        $bookings = $query
            ->with('room')
            ->orderByDesc('created_at')
            ->paginate(10)->withQueryString();

        return view('bookings.index', compact('bookings'));
    }

    /**
     * Show the booking creation form.
     * If a room_id is passed via query string, pre-select that room.
     */
    public function create(Request $request): View
    {
        $rooms = Room::where('is_active', true)->orderBy('name')->get();
        $selectedRoom = $request->query('room_id')
            ? Room::find($request->query('room_id'))
            : null;

        return view('bookings.create', compact('rooms', 'selectedRoom'));
    }

    /**
     * Store a new booking after validating for time conflicts.
     */
    public function store(Request $request): RedirectResponse
    {
        $snapshot = Carbon::now('Asia/Jakarta')->toImmutable();
        $validated = $request->validate([
            'room_id' => ['required', 'exists:rooms,id'],
            'date' => ['bail', 'required', 'string', 'regex:/\A[0-9]{4}-[0-9]{2}-[0-9]{2}\z/', 'date_format:Y-m-d'],
            'start_time' => ['bail', 'required', 'string', 'regex:/\A(?:[01][0-9]|2[0-3]):[0-5][05]\z/'],
            'end_time' => ['bail', 'required', 'string', 'regex:/\A(?:[01][0-9]|2[0-3]):[0-5][05]\z/'],
            'purpose' => ['nullable', 'string', 'max:255'],
        ], [
            'date.after_or_equal' => 'The booking date cannot be in the past.',
            'end_time.after' => 'End time must be after start time.',
        ]);

        if ($validated['date'] < $snapshot->format('Y-m-d') || $validated['date'] > $snapshot->addDays(14)->format('Y-m-d')) {
            throw ValidationException::withMessages(['date' => 'Choose a date from today through 14 days ahead (WIB).']);
        }

        // Parse only after strict shape/calendar validation; never normalize invalid input.
        $start = Carbon::createFromFormat('!Y-m-d H:i', $validated['date'].' '.$validated['start_time'], 'Asia/Jakarta')->toImmutable();
        $end = Carbon::createFromFormat('!Y-m-d H:i', $validated['date'].' '.$validated['end_time'], 'Asia/Jakarta')->toImmutable();
        if ($validated['start_time'] < '07:00' || $validated['end_time'] > '21:00') {
            throw ValidationException::withMessages(['start_time' => 'Booking hours are 07:00–21:00 WIB.']);
        }
        $minutes = $start->diffInMinutes($end, false);
        if ($minutes < 30 || $minutes > 240) {
            throw ValidationException::withMessages(['end_time' => 'End must follow start on the same day, with a duration of 30–240 minutes.']);
        }
        if ($start->lessThan($snapshot)) {
            throw ValidationException::withMessages(['start_time' => 'Start time must not be earlier than the current server time (WIB).']);
        }

        $startDateTime = $start->utc()->format('Y-m-d H:i:s');
        $endDateTime = $end->utc()->format('Y-m-d H:i:s');

        $room = Room::findOrFail($validated['room_id']);

        // Check for booking conflicts on this room
        $hasApprovedConflict = $room->hasConflict($startDateTime, $endDateTime, null, [Booking::STATUS_APPROVED]);
        $hasPendingConflict = $room->hasConflict($startDateTime, $endDateTime, null, [Booking::STATUS_PENDING]);

        if ($hasApprovedConflict) {
            $suggestions = $this->suggestAlternatives($startDateTime, $endDateTime, $room->capacity);

            return back()->withInput()->withErrors([
                'room_id' => 'This room is already booked and approved for the selected time slot. Please see suggested alternatives below or choose a different time.',
            ])->with('suggestions', $suggestions);
        }

        $booking = Booking::create([
            'user_id' => Auth::id(),
            'room_id' => $room->id,
            'start_time' => $startDateTime,
            'end_time' => $endDateTime,
            'purpose' => $validated['purpose'] ?? null,
            'status' => Booking::STATUS_PENDING,
        ]);

        // Dispatch notification to USER (In-App + Email) — notifyNow() bypasses queue
        $booking->user->notifyNow(new BookingSubmittedNotification($booking));

        // Dispatch notification to ALL ADMINS (In-App ONLY, batch strategy)
        User::where('is_admin', true)->each(function (User $admin) use ($booking) {
            $admin->notifyNow(new AdminNewBookingNotification($booking));

            event(new RealtimeNotificationEvent(
                user: $admin,
                title: '📋 New Booking Request',
                message: "{$booking->user->name} booked {$booking->room->name}.",
                actionUrl: route('admin.bookings.index', [], false)
            ));
        });

        if ($hasPendingConflict) {
            return redirect()->route('dashboard')
                ->with('success', 'Your booking request has been submitted!')
                ->with('warning', 'Please note that there is another pending request for this room at the same time. The admin will review all requests.');
        }

        return redirect()->route('dashboard')
            ->with('success', 'Your booking request has been submitted! Please wait for admin approval.');
    }

    /**
     * Cancel (delete) a user's own booking if it is still pending.
     */
    public function destroy(Booking $booking): RedirectResponse
    {
        // Users can only cancel their own pending bookings
        if ($booking->user_id !== Auth::id()) {
            abort(403);
        }

        if (! $booking->isPending()) {
            return back()->with('error', 'Only pending bookings can be cancelled.');
        }

        // Send cancellation notification BEFORE updating status — notifyNow() bypasses queue
        $booking->user->notifyNow(new BookingCancelledNotification($booking));

        // Soft-cancel with audit fields
        $booking->update([
            'status' => Booking::STATUS_CANCELLED,
            'cancelled_by' => Auth::id(),
            'cancelled_at' => now(),
        ]);

        return back()->with('success', 'Your booking has been cancelled.');
    }

    /**
     * Suggest available rooms based on time and capacity.
     */
    protected function suggestAlternatives(string $startDateTime, string $endDateTime, int $requestedCapacity)
    {
        return Room::where('capacity', '>=', $requestedCapacity)
            ->where('is_active', true)
            ->get()
            ->filter(function ($room) use ($startDateTime, $endDateTime) {
                return ! $room->hasConflict($startDateTime, $endDateTime);
            })
            ->sortBy('capacity') // Closest match first
            ->take(3)
            // Flashed to a JSON session, so keep plain arrays rather than models.
            ->map->only(['id', 'name', 'capacity', 'building'])
            ->values()
            ->all();
    }
}
