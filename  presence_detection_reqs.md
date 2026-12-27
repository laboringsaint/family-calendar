# Family Calendar: Chuchote Ambient Assistant Integration

## Objective

Integrate the family chalkboard calendar with Chuchote, an independent local AI assistant running on the same machine.

When a household member approaches the calendar, the display should wake and a personalized greeting should appear as a temporary text bubble that automatically fades away.

Chuchote is responsible for presence detection, facial recognition, AI-generated messages, and conversation processing.

The family calendar is responsible for displaying messages, managing display behavior, providing calendar context, and facilitating touchscreen interactions.

The integration must preserve the existing chalkboard aesthetic and all existing calendar functionality.

## 1. Existing Environment

- Host: Asahel.
- Hardware: Microsoft Surface Pro 3, Intel Core i7.
- Operating system: Ubuntu with Wayland.
- Display: 55-inch television.
- Touchscreen: 20-point infrared touch frame.
- Existing family chalkboard calendar application.
- Existing SQLite database.
- External Chuchote background service.
- Existing ChatGPT integration.

The touchscreen and calendar currently work as expected.

Review the existing repository before making changes. Follow existing architectural patterns and reuse existing components wherever practical.

## 2. Separation of Responsibilities

The family calendar must not implement:

- Webcam image processing.
- Facial recognition.
- Facial embedding storage.
- Ollama inference.
- AI greeting generation.
- Voice recognition.
- Text-to-speech.

These responsibilities belong to Chuchote.

The calendar application owns:

- Calendar data.
- Calendar presentation.
- Handwriting and drawing.
- Household member profiles and preferences.
- Display sleep and wake behavior.
- Chuchote message presentation.
- Interactive text conversation UI.

Communicate with Chuchote through its local HTTP API and Server-Sent Events stream.

Do not directly access Chuchote's internal database or source code.

## 3. Chuchote API Integration

Default proposed Chuchote address:

`http://127.0.0.1:8765`

Make the address configurable.

If required by the existing frontend architecture, proxy Chuchote requests through the calendar backend to avoid browser cross-origin restrictions.

### GET /api/v1/health

Example response:

```json
{
  "status": "ok",
  "camera_available": true,
  "recognition_available": true,
  "ollama_available": true,
  "calendar_available": true
}
```

### GET /api/v1/presence

Example response:

```json
{
  "present": true,
  "people": [
    {
      "person_id": "kyla",
      "display_name": "Kyla"
    }
  ],
  "unknown_count": 0,
  "timestamp": "2026-12-23T19:00:00Z"
}
```

### GET /api/v1/events

Subscribe to the Chuchote SSE stream.

Supported event types:

- `presence.changed`
- `person.arrived`
- `person.departed`
- `message.created`

Example SSE message:

```text
event: message.created
data: {"id":"unique-message-id","type":"greeting","person_ids":["kyla"],"text":"Good morning, Kyla!","duration_ms":6000,"created_at":"2026-12-23T19:00:00Z"}
```

Supported message types:

- `greeting`
- `reminder`
- `announcement`

Requirements:

- Automatically reconnect when the connection is interrupted.
- Use the presence endpoint to recover current state after reconnection.
- Deduplicate messages using their unique identifiers.
- Discard stale greeting messages.
- Handle malformed or unsupported events gracefully.
- Do not block normal calendar functionality if Chuchote is unavailable.

## 4. Calendar Context API

Expose a local REST endpoint allowing Chuchote to retrieve relevant calendar information.

The family calendar remains the authoritative source of calendar data.

### GET /api/v1/assistant/context

Example request:

`GET /api/v1/assistant/context?person_id=kyla&days=30`

Example response:

```json
{
  "timezone": "America/New_York",
  "generated_at": "2026-12-23T19:00:00Z",
  "revision": "calendar-context-revision",
  "people": [
    {
      "id": "kyla",
      "display_name": "Kyla"
    }
  ],
  "events": [
    {
      "id": "event-id",
      "title": "Example appointment",
      "start": "2026-12-24T09:00:00-05:00",
      "end": "2026-12-24T10:00:00-05:00",
      "all_day": false,
      "person_ids": ["kyla"],
      "scope": "personal",
      "category": "appointment"
    }
  ]
}
```

Requirements:

- Support filtering by household member.
- Include applicable shared family events.
- Support a configurable future date range through the `days` parameter.
- Support household-wide context when `person_id` is omitted.
- Include birthdays, holidays, vacations, appointments, and other relevant events when available.
- Preserve correct timezone information.
- Correctly handle all-day events.
- Expand recurring events when supported by the existing calendar architecture.
- Return structured data rather than natural-language summaries.
- Return a stable revision value that changes when relevant context changes.
- Do not invent data that is not present in the calendar.
- Keep the endpoint read-only.

Personal calendar details are explicitly permitted in Chuchote greetings, even when other household members or guests are present.

Future Apple Calendar and Google Calendar integrations should automatically become available to Chuchote through this endpoint without requiring Chuchote-specific changes.

## 5. Household Member Profiles

Support stable household member identifiers shared with Chuchote.

Initial household members:

- `isaac` — Isaac
- `kyla` — Kyla
- `kaylyn` — Kaylyn
- `kami` — Kami
- `amelia` — Amelia

Reuse the existing household member model if one exists.

Support profile information such as:

- Unique identifier.
- Display name.
- Birthday, if configured.
- Preferred chalk color.
- Associated calendars.
- Assistant greeting preferences.

Avoid duplicating profile information across unrelated database tables.

Facial enrollment and biometric data remain entirely within Chuchote.

## 6. Ambient Greeting UI

Create a reusable UI component for displaying temporary messages from Chuchote.

When a `message.created` event is received, display the supplied text in a speech bubble.

Visual requirements:

- Match the existing chalkboard aesthetic.
- Use a subtle, elegant speech-bubble design.
- Include a small Chuchote identifier.
- Remain readable from several feet away.
- Use smooth fade-in and fade-out animations.
- Avoid unnecessary visual clutter.
- Do not permanently occupy calendar space.
- Do not resize or shift the calendar grid.
- Do not modify existing calendar content.
- Do not interfere with handwriting or drawing.
- Do not intercept touchscreen input for passive messages.

Suggested initial configuration:

- Position: Bottom center.
- Fade-in: 300 milliseconds.
- Default visible duration: 6 seconds.
- Fade-out: 1.5 seconds.
- Pointer events: Disabled.

Respect the message's `duration_ms` when supplied, within reasonable configurable limits.

All presentation settings should be configurable.

The intended experience is that someone approaches the calendar, sees a personalized greeting, and the greeting disappears naturally without requiring any interaction.

## 7. Message Presentation Management

Implement a lightweight message queue.

Requirements:

- Display one ambient message at a time.
- Prevent overlapping greeting bubbles.
- Deduplicate messages by identifier.
- Discard expired or stale messages.
- Prevent excessive queued messages.
- Prioritize relevant reminders over ordinary greetings.
- Avoid showing outdated greetings after reconnection.
- Avoid unnecessarily interrupting active handwriting.
- Allow ambient messages to be disabled through settings.

Chuchote owns greeting frequency and personalization logic. The calendar should not independently generate personalized greetings or implement a second per-person greeting cooldown.

## 8. Presence-Aware Display Management

Use Chuchote presence events to control the calendar display.

Requirements:

- Wake the display when presence is detected.
- Keep the display awake while someone is present.
- Keep the display awake while someone is interacting with the touchscreen.
- Begin an inactivity countdown when nobody is present.
- Reset the inactivity countdown on touchscreen interaction.
- Return the display to sleep after the configured timeout.
- Do not sleep during active handwriting or drawing.
- Continue running the calendar application while the display is asleep.
- Do not suspend the entire operating system.

Suggested absence timeout: 2 minutes.

Investigate the display-control mechanisms available under Ubuntu Wayland.

Do not assume that X11 commands such as `xset` will work.

Prefer actual display standby or power management when supported by the television and operating system.

If actual display standby cannot be controlled reliably, provide a fullscreen black-screen fallback.

Clearly distinguish actual display standby from simulated sleep.

The webcam and Chuchote must remain operational while the display is asleep.

If a greeting arrives while the display is waking, wait until the calendar is visible before starting the greeting's display timer.

## 9. Interactive Chuchote Text Chat

Add a small, unobtrusive Chuchote icon to the existing calendar interface.

When tapped, open a conversation panel that matches the chalkboard aesthetic.

Requirements:

- Display conversation history.
- Provide a text input field.
- Support touchscreen keyboard input.
- Provide a send button.
- Display a loading indicator while Chuchote generates a response.
- Support closing the conversation panel.
- Preserve the calendar's underlying state.
- Handle service failures gracefully.
- Support starting a new conversation.
- Keep interactive conversation responses separate from temporary greeting bubbles.

Use the following Chuchote endpoint:

### POST /api/v1/chat

Example request:

```json
{
  "conversation_id": "unique-conversation-id",
  "person_id": "kyla",
  "message": "What do I have going on tomorrow?"
}
```

Example response:

```json
{
  "conversation_id": "unique-conversation-id",
  "message_id": "unique-message-id",
  "text": "You have two events scheduled tomorrow."
}
```

Use the currently recognized household member when exactly one person is confidently identified.

If multiple people are present, allow the user to select their identity or continue without a specified identity.

Do not automatically assign the conversation to an arbitrary recognized person.

ChatGPT integration must remain unchanged.

## 10. Configuration and Settings

Provide configurable settings for:

- Enable or disable Chuchote integration.
- Chuchote service address.
- Enable or disable ambient greetings.
- Enable or disable proactive reminders.
- Enable or disable presence-based display management.
- Display inactivity timeout.
- Greeting display duration.
- Greeting position.
- Animation durations.
- Enable or disable interactive Chuchote chat.

Persist settings using the application's existing configuration architecture.

## 11. Diagnostics

Provide a simple diagnostics mechanism for troubleshooting the integration.

Display or make available:

- Chuchote connection status.
- Camera availability.
- Facial recognition availability.
- Ollama availability.
- Current presence state.
- Currently recognized household members.
- Last received message.
- SSE connection status.
- Display sleep or wake state.

Keep diagnostic information out of the normal calendar view.

Provide a development-only mechanism to simulate:

- A household member arriving.
- A household member departing.
- Multiple household members arriving.
- An unknown guest arriving.
- A greeting message.
- A reminder message.
- Chuchote becoming unavailable.

This should allow UI development and testing before Chuchote's webcam functionality is complete.

## 12. Reliability and Performance

The calendar is the primary application and must remain responsive.

Requirements:

- Never block calendar rendering while waiting for Chuchote.
- Never block handwriting or drawing.
- Handle Chuchote being offline.
- Handle Chuchote restarting.
- Reconnect automatically.
- Avoid excessive polling.
- Use SSE for real-time updates.
- Clean up event subscriptions and animation timers.
- Avoid memory leaks.
- Avoid unnecessary frontend rendering.
- Do not allow assistant failures to crash the calendar.
- Render assistant messages as plain text, not executable HTML.

If Chuchote becomes unavailable, normal calendar functionality must continue uninterrupted.

## 13. Acceptance Criteria

The implementation is considered successful when:

- The calendar continues working without Chuchote.
- The calendar connects automatically when Chuchote becomes available.
- A presence event wakes the display.
- A recognized person's greeting appears promptly.
- Greeting bubbles fade away automatically.
- Greeting bubbles do not interfere with touchscreen input.
- Existing handwriting and drawing remain fully functional.
- Multiple messages are handled without overlapping.
- The calendar exposes accurate structured context to Chuchote.
- Interactive text conversations work.
- ChatGPT integration remains functional.
- The display remains awake during presence or touchscreen interaction.
- The display sleeps after the configured inactivity period.
- Chuchote failures do not affect normal calendar operations.

## 14. Implementation Approach

Implement incrementally:

1. Review the existing calendar architecture.
2. Implement the read-only calendar context API.
3. Establish stable household member identifiers.
4. Implement the Chuchote API client.
5. Implement a development-only event simulator.s
6. Implement the ambient greeting component.
7. Implement message queuing and deduplication.
8. Integrate real-time presence events.
9. Implement display sleep and wake behavior.
10. Implement interactive text chat.
11. Add settings and diagnostics.
12. Test on the actual Surface Pro 3 and 55-inch touchscreen.

Document configuration settings, API contracts, dependencies, architectural decisions, and any hardware-specific limitations.

Do not modify the Chuchote repository. Coordinate integration through the documented API contract.