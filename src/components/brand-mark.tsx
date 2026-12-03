import brandMarkUrl from "@/assets/cyphersoft-mark.png";
import { COMPANY_NAME } from "@/lib/brand";

/** The Cyphersoft circle "C" logo mark (transparent background). Size it with className. */
export function BrandMark({ className = "h-10 w-10" }: { className?: string }) {
  return (
    <img
      src={brandMarkUrl}
      alt={`${COMPANY_NAME} logo`}
      className={`${className} shrink-0 object-contain`}
      draggable={false}
    />
  );
}
