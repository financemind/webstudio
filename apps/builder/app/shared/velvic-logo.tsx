import type { CSSProperties } from "react";
import { brand } from "./brand";

const fontFace = `@font-face{font-family:"${brand.wordmarkFontFamily}";src:url("${brand.assets.wordmarkFont}") format("woff2");font-weight:400;font-style:normal;font-display:swap}`;

/** Velvic "V" icon with an optional wordmark set in Knewave. */
export const VelvicLogo = ({
  size = 48,
  wordmark = false,
  style,
}: {
  size?: number | string;
  wordmark?: boolean;
  style?: CSSProperties;
}) => {
  const px = typeof size === "number" ? `${size}px` : size;
  return (
    <span
      role="img"
      aria-label={brand.name}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.25em",
        lineHeight: 1,
        ...style,
      }}
    >
      <img
        src={brand.assets.icon256}
        alt=""
        width={px}
        height={px}
        style={{ width: px, height: px, display: "block" }}
      />
      {wordmark && (
        <>
          <style>{fontFace}</style>
          <span
            aria-hidden
            style={{
              fontFamily: `"${brand.wordmarkFontFamily}", cursive`,
              fontSize: `calc(${px} * 0.7)`,
              color: `light-dark(${brand.colors.dark}, ${brand.colors.yellow})`,
            }}
          >
            {brand.name}
          </span>
        </>
      )}
    </span>
  );
};
