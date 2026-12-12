/** The PlanetScale mark (a trademark of PlanetScale, Inc.), used to identify the integration. */
export const PLANETSCALE_MARK_PATH =
    'M0 12C0 5.373 5.373 0 12 0c4.873 0 9.067 2.904 10.947 7.077l-15.87 15.87a11.981 11.981 0 0 1-1.935-1.099L14.99 12H12l-8.485 8.485A11.962 11.962 0 0 1 0 12Zm12.004 12L24 12.004C23.998 18.628 18.628 23.998 12.004 24Z';

/** Monochrome like the brand mark; it follows the text colour of the host theme. */
export function PlanetScaleMark({size = 18}: {size?: number}) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
        >
            <path d={PLANETSCALE_MARK_PATH} />
        </svg>
    );
}
