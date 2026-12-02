import { ImageResponse } from "next/og";

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="24" fill="#bedb62"/><g fill="#263b28"><ellipse cx="8.5" cy="22" rx="3.8" ry="5" transform="rotate(-22 8.5 22)"/><ellipse cx="16" cy="13" rx="4" ry="5.2" transform="rotate(-10 16 13)"/><ellipse cx="24" cy="10.5" rx="4" ry="5.2"/><ellipse cx="32" cy="13" rx="4" ry="5.2" transform="rotate(10 32 13)"/><ellipse cx="39.5" cy="22" rx="3.8" ry="5" transform="rotate(22 39.5 22)"/><path d="M24 24c-6.5 0-13 8.5-13 14.5 0 4 3 5.8 6.8 4.4 2.2-.8 4-1.4 6.2-1.4s4 .6 6.2 1.4c3.8 1.4 6.8-.4 6.8-4.4 0-6-6.5-14.5-13-14.5Z"/></g></svg>`;
const DATA_URI = `data:image/svg+xml;base64,${Buffer.from(SVG).toString("base64")}`;

/** PNG version of public/icon.svg at the given size. */
export function brandIconPng(size: number) {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#f7f7f1" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={DATA_URI} width={size} height={size} alt="" />
      </div>
    ),
    { width: size, height: size }
  );
}
