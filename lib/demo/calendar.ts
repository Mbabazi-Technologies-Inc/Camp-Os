import type { CalendarEvent } from "@/lib/calendar";
import { campISODate } from "@/lib/dates";

function at(offsetDays: number, hour: number, minutes = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, minutes, 0, 0);
  return d.toISOString();
}

// Sample agenda shown in demo mode, so the calendar section is explorable
// before a real Google account is connected.
export function demoCalendarEvents(): CalendarEvent[] {
  return [
    {
      id: "demo-event-1",
      summary: "Staff planning meeting",
      location: "Camp office",
      start: at(0, 15),
      end: at(0, 16),
      allDay: false,
      htmlLink: null,
    },
    {
      id: "demo-event-2",
      summary: "Furnace service - lodge",
      location: null,
      start: at(2, 9),
      end: at(2, 11),
      allDay: false,
      htmlLink: null,
    },
    {
      id: "demo-event-3",
      summary: "Grace Fellowship youth retreat",
      location: "Lodge and chapel",
      // Same stay as demo-group-1 in seed.ts; an all-day event ends the day after.
      start: campISODate(4),
      end: campISODate(7),
      allDay: true,
      htmlLink: null,
    },
    {
      id: "demo-event-4",
      summary: "Board meeting",
      location: "Zoom",
      start: at(5, 19),
      end: at(5, 20, 30),
      allDay: false,
      htmlLink: null,
    },
  ];
}
