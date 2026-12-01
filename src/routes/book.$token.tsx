import { createFileRoute } from "@tanstack/react-router";
import { BookingPage } from "@/features/booking/ui/booking-page";

// Public: recipients of a {{booking_link}} email book a meeting here without signing in.
export const Route = createFileRoute("/book/$token")({
  head: () => ({
    meta: [
      { title: "Book a meeting | Support Your School" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: BookingRoute,
});

function BookingRoute() {
  const { token } = Route.useParams();
  return <BookingPage token={token} />;
}
