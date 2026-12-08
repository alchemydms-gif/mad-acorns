import Image from "next/image";
import { fullLogo, headerLogo } from "@/lib/brand-logo";

/** Product mark for the top bar: acorns beside the wordmark, sized for that bar. */
export function HeaderLogo() {
  return (
    <Image
      src={headerLogo.src}
      alt="MadAcorns"
      width={headerLogo.width}
      height={headerLogo.height}
      priority
      sizes="172px"
      className="h-8 w-auto sm:h-9"
    />
  );
}

/** Stacked acorns and wordmark for the sign-in page. */
export function FullLogo() {
  return (
    <Image
      src={fullLogo.src}
      alt="MadAcorns"
      width={fullLogo.width}
      height={fullLogo.height}
      priority
      sizes="240px"
      className="h-auto w-[240px] max-w-full"
    />
  );
}
