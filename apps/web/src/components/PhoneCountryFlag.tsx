import clsx from "clsx";
import { useState } from "react";

/** PNG leve (funciona no Windows onde emoji de bandeira não renderiza). */
export function phoneCountryFlagSrc(iso2: string): string {
  const iso = iso2.trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(iso)) return "";
  return `https://flagcdn.com/24x18/${iso}.png`;
}

export function PhoneCountryFlag({
  iso2,
  className,
  size = "md",
}: {
  iso2: string;
  className?: string;
  size?: "sm" | "md";
}) {
  const [failed, setFailed] = useState(false);
  const src = phoneCountryFlagSrc(iso2);
  const box = size === "sm" ? "h-[14px] w-[20px]" : "h-[18px] w-[24px]";

  if (!src || failed) {
    return (
      <span
        className={clsx(
          "inline-flex items-center justify-center rounded-sm bg-gray-100 text-[9px] font-bold uppercase text-gray-600 dark:bg-ink-800 dark:text-ink-300",
          box,
          className,
        )}
        aria-hidden
      >
        {iso2.slice(0, 2)}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={24}
      height={18}
      className={clsx("inline-block rounded-sm object-cover shadow-sm", box, className)}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}