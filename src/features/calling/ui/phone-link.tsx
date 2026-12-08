import { telHref } from "../../../../convex/callLog.lib";

/** A phone number in a list that dials when clicked (without opening the row). */
export function PhoneLink({ value }: { value: string }) {
  const href = telHref(value);
  if (!value) return <>-</>;
  if (!href) return <>{value}</>;
  return (
    <a
      href={href}
      className="text-primary underline-offset-2 hover:underline"
      title={`Call ${value}`}
      onClick={(event) => event.stopPropagation()}
    >
      {value}
    </a>
  );
}
