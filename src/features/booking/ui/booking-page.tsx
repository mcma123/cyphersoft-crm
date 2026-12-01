import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAction } from "convex/react";
import { CalendarCheck2, CalendarClock, LoaderCircle, Video } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Slot = { startAt: string; endAt: string; date: string; time: string };
type AvailabilityState =
  | { state: "invalid" | "expired" | "cancelled" | "unavailable" | "taken"; salespersonName?: string }
  | { state: "group"; salespersonName: string; timeZone: string; title: string; startAt: string; endAt: string; full: boolean }
  | { state: "booked"; salespersonName: string; recipientName: string; slotStartAt: string | null; joinUrl: string | null; recipientEmail: string; timeZone: string; confirmationMessage: string }
  | { state: "open"; salespersonName: string; recipientName: string; timeZone: string; meetingMinutes: number; slots: Slot[]; onlyDate?: string | null };
// `companyName`: the deployment's Company Profile name (the only profile detail the public page gets).
type Availability = AvailabilityState & { companyName: string };

/** Company name shown above every booking-page card; blank until the availability has loaded. */
const CompanyNameContext = createContext("");

function errorText(error: unknown) {
  const data = (error as { data?: unknown })?.data;
  if (typeof data === "string") return data;
  return error instanceof Error ? error.message.replace(/^.*Uncaught ConvexError: /, "").split("\n")[0] : "Please try again.";
}

// `date` is already the workspace-local day, so it is formatted as a plain calendar date.
function formatDay(date: string) {
  return new Intl.DateTimeFormat("en-ZA", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

function formatWhen(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date(iso));
}

function Shell({ children }: { children: React.ReactNode }) {
  const companyName = useContext(CompanyNameContext);
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto w-full max-w-xl rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200 sm:p-8">
        {companyName ? <p className="text-xs font-semibold uppercase tracking-wide text-primary">{companyName}</p> : null}
        {children}
      </div>
      <p className="mx-auto mt-6 max-w-xl text-center text-xs text-slate-500">
        Your details are only used to arrange this meeting. See our{" "}
        <a className="underline" href="/privacy-policy">privacy policy</a>.
      </p>
    </main>
  );
}

type Details = { name: string; email: string; company: string; phone: string };

function DetailsFields({ details, onChange }: { details: Details; onChange: (next: Details) => void }) {
  return (
    <div className="mt-6 grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor="booking-name">Your name</Label>
        <Input id="booking-name" autoComplete="name" maxLength={120} value={details.name} onChange={(event) => onChange({ ...details, name: event.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="booking-email">Email</Label>
        <Input id="booking-email" type="email" autoComplete="email" maxLength={200} value={details.email} onChange={(event) => onChange({ ...details, email: event.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="booking-company">Organization</Label>
        <Input id="booking-company" autoComplete="organization" maxLength={160} value={details.company} onChange={(event) => onChange({ ...details, company: event.target.value })} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="booking-phone">Phone</Label>
        <Input id="booking-phone" type="tel" autoComplete="tel" maxLength={40} value={details.phone} onChange={(event) => onChange({ ...details, phone: event.target.value })} />
      </div>
    </div>
  );
}

function formatTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-ZA", { timeZone, timeStyle: "short" }).format(new Date(iso));
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <Shell>
      <h1 className="mt-3 text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-slate-600">{body}</p>
    </Shell>
  );
}

// `personal`: a salesperson's reusable link (/meet/<token>, shared on WhatsApp etc.). The booker
// enters their details, and after booking moves to their own one-time link (/book/<token>).
export function BookingPage({ token, personal = false }: { token: string; personal?: boolean }) {
  const [companyName, setCompanyName] = useState("");
  return (
    <CompanyNameContext.Provider value={companyName}>
      <BookingPageContent token={token} personal={personal} onCompanyName={setCompanyName} />
    </CompanyNameContext.Provider>
  );
}

function BookingPageContent({
  token,
  personal,
  onCompanyName,
}: {
  token: string;
  personal: boolean;
  onCompanyName: (companyName: string) => void;
}) {
  const navigate = useNavigate();
  const getEmailedAvailability = useAction(api.bookingLinkActions.getBookingAvailability);
  const getPersonalAvailability = useAction(api.bookingLinkActions.getPersonalBookingAvailability);
  const getAvailability = personal ? getPersonalAvailability : getEmailedAvailability;
  const bookSlot = useAction(api.bookingLinkActions.bookSlot);
  const bookPersonalSlot = useAction(api.bookingLinkActions.bookPersonalSlot);
  const registerForGroup = useAction(api.bookingLinkActions.registerForGroupSession);
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);
  const [details, setDetails] = useState({ name: "", email: "", company: "", phone: "" });
  const detailsComplete = Boolean(
    details.name.trim() && details.email.trim() && details.company.trim() && details.phone.trim(),
  );
  const contactHint = personal ? "contact us" : "reply to the email";
  const [data, setData] = useState<Availability | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [selected, setSelected] = useState<Slot | null>(null);
  const [booking, setBooking] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);

  async function load() {
    setLoadError(null);
    try {
      const result = (await getAvailability({ token })) as Availability;
      onCompanyName(result.companyName);
      setData(result);
      if (result.state === "open") setDay((current) => current && result.slots.some((slot) => slot.date === current) ? current : result.slots[0]?.date ?? null);
    } catch (error) {
      setLoadError(errorText(error));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const days = useMemo(() => {
    if (data?.state !== "open") return [];
    return [...new Set(data.slots.map((slot) => slot.date))];
  }, [data]);

  if (loadError) return <Message title="Something went wrong" body={`${loadError} Please refresh the page to try again.`} />;
  if (!data) {
    return (
      <Shell>
        <div className="flex items-center gap-2 py-10 text-slate-600">
          <LoaderCircle className="h-5 w-5 animate-spin" /> Loading available times…
        </div>
      </Shell>
    );
  }
  if (data.state === "invalid") {
    return (
      <Message
        title="Link not found"
        body={personal ? "This booking link is not valid. Please ask for a new link." : "This booking link is not valid. Please use the link from your email, or reply to it and we will help."}
      />
    );
  }
  if (data.state === "taken") return <Message title="This time has been booked" body={`Someone has already booked this time. Please ${contactHint} and we will find another time with you.`} />;
  if (data.state === "expired" || data.state === "cancelled") return <Message title="This link has expired" body={`Please ${contactHint} and we will send you a new link.`} />;
  if (data.state === "unavailable") return <Message title="Booking is temporarily unavailable" body={`We cannot show ${data.salespersonName ? `${data.salespersonName}'s` : "the"} calendar right now. Please try again later or ${contactHint}.`} />;
  if (data.state === "booked") {
    return (
      <Shell>
        <CalendarCheck2 className="mt-4 h-10 w-10 text-emerald-600" />
        <h1 className="mt-3 text-2xl font-semibold">You're booked</h1>
        <p className="mt-2 text-slate-600">
          {data.slotStartAt ? <>Your meeting with {data.salespersonName} is on <strong>{formatWhen(data.slotStartAt, data.timeZone)}</strong>. </> : null}
          A calendar invitation and confirmation email have been sent to {data.recipientEmail}.
        </p>
        {data.confirmationMessage ? (
          <div className="mt-4 space-y-2 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
            {data.confirmationMessage.split(/\n+/).map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>
        ) : null}
        {data.joinUrl ? (
          <Button asChild className="mt-5 gap-2">
            <a href={data.joinUrl} target="_blank" rel="noreferrer"><Video className="h-4 w-4" /> Google Meet link</a>
          </Button>
        ) : null}
      </Shell>
    );
  }

  if (data.state === "group") {
    if (alreadyRegistered) {
      return <Message title="You're already registered" body={`${details.email} is already registered for ${data.title}. Check your email for the Google Meet link.`} />;
    }
    return (
      <Shell>
        <h1 className="mt-3 text-2xl font-semibold">{data.title}</h1>
        <p className="mt-2 text-slate-600">
          With {data.salespersonName} on <strong>{formatWhen(data.startAt, data.timeZone)}</strong> until{" "}
          {formatTime(data.endAt, data.timeZone)} ({data.timeZone.replace(/_/g, " ")} time), on Google Meet.
        </p>
        {data.full ? (
          <p className="mt-6 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">This session is full. Please contact us and we will let you know about the next one.</p>
        ) : (
          <>
            <p className="mt-4 text-sm text-slate-600">Register below and we will email you the Google Meet link and a calendar invite.</p>
            <DetailsFields details={details} onChange={setDetails} />
            {bookError ? <p className="mt-4 text-sm text-red-600" role="alert">{bookError}</p> : null}
            <Button
              className="mt-6 w-full gap-2"
              size="lg"
              disabled={booking || !detailsComplete}
              onClick={async () => {
                setBooking(true);
                setBookError(null);
                try {
                  const result = await registerForGroup({ token, ...details });
                  if (result.alreadyRegistered || !result.token) {
                    setAlreadyRegistered(true);
                    return;
                  }
                  await navigate({ to: "/book/$token", params: { token: result.token } });
                } catch (error) {
                  setBookError(errorText(error));
                  await load();
                } finally {
                  setBooking(false);
                }
              }}
            >
              {booking ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
              Register
            </Button>
          </>
        )}
      </Shell>
    );
  }
  if (data.state !== "open") return null;
  const daySlots = data.slots.filter((slot) => slot.date === day);
  return (
    <Shell>
      <h1 className="mt-3 text-2xl font-semibold">Book a meeting with {data.salespersonName}</h1>
      <p className="mt-2 text-slate-600">
        {data.recipientName ? `Hi ${data.recipientName.split(" ")[0]}, choose` : "Choose"} a time{data.onlyDate ? <> on <strong>{formatDay(data.onlyDate)}</strong></> : " that suits you"}. The meeting is{" "}
        {data.meetingMinutes} minutes on Google Meet. Times are shown in {data.timeZone.replace(/_/g, " ")} time.
      </p>
      {!days.length ? (
        <p className="mt-6 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
          {data.onlyDate
            ? `There are no open times left on ${formatDay(data.onlyDate)}.`
            : "There are no open times in the next few days."}{" "}
          Please {contactHint} and we will find a time with you.
        </p>
      ) : (
        <>
          <div className="mt-6 flex gap-2 overflow-x-auto pb-2" role="tablist" aria-label="Choose a day">
            {days.map((date) => (
              <button
                key={date}
                type="button"
                role="tab"
                aria-selected={date === day}
                onClick={() => { setDay(date); setSelected(null); setBookError(null); }}
                className={`shrink-0 rounded-lg border px-3 py-2 text-sm ${date === day ? "border-primary bg-primary text-primary-foreground" : "border-slate-200 hover:bg-slate-50"}`}
              >
                {formatDay(date)}
              </button>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {daySlots.map((slot) => (
              <button
                key={slot.startAt}
                type="button"
                onClick={() => { setSelected(slot); setBookError(null); }}
                className={`rounded-lg border px-2 py-2 text-sm font-medium ${selected?.startAt === slot.startAt ? "border-primary bg-primary/10 text-primary" : "border-slate-200 hover:bg-slate-50"}`}
              >
                {slot.time}
              </button>
            ))}
          </div>
          {personal ? <DetailsFields details={details} onChange={setDetails} /> : null}
          {bookError ? <p className="mt-4 text-sm text-red-600" role="alert">{bookError}</p> : null}
          <Button
            className="mt-6 w-full gap-2"
            size="lg"
            disabled={!selected || booking || (personal && !detailsComplete)}
            onClick={async () => {
              if (!selected) return;
              setBooking(true);
              setBookError(null);
              try {
                if (personal) {
                  const result = await bookPersonalSlot({ token, startAt: selected.startAt, ...details });
                  // The booker's own link shows the confirmation (and still works if they come back).
                  await navigate({ to: "/book/$token", params: { token: result.token } });
                  return;
                }
                await bookSlot({ token, startAt: selected.startAt });
                await load();
              } catch (error) {
                setBookError(errorText(error));
                setSelected(null);
                await load();
              } finally {
                setBooking(false);
              }
            }}
          >
            {booking ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
            {selected ? `Book ${formatDay(selected.date)} at ${selected.time}` : "Choose a time"}
          </Button>
        </>
      )}
    </Shell>
  );
}
