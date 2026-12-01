import { createFileRoute } from "@tanstack/react-router";
import { BookingPage } from "@/features/booking/ui/booking-page";

// Public: a salesperson's personal booking link (shared on WhatsApp etc.); anyone can book without signing in.
export const Route = createFileRoute("/meet/$token")({
  head: () => ({
    meta: [
      { title: "Book a meeting | Support Your School" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: MeetRoute,
});

function MeetRoute() {
  const { token } = Route.useParams();
  // Keyed so moving between links starts a fresh page.
  return <BookingPage key={token} token={token} personal />;
}
