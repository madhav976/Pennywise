"use client";

import { memo } from "react";
import { arcPath } from "./arc-path";
import { usePieHover, usePieStable } from "./pie-context";

// Calculate the translation offset for a slice to "pop out" along its radial axis
function getSliceOffset(
  startAngle: number,
  endAngle: number,
  distance: number
): { x: number; y: number } {
  const midAngle = (startAngle + endAngle) / 2;
  return {
    x: Math.sin(midAngle) * distance,
    y: -Math.cos(midAngle) * distance,
  };
}

/** Hover effect types */
export type PieSliceHoverEffect = "translate" | "grow" | "none";

export interface PieSliceProps {
  /** Index of the slice in the data array */
  index: number;
  /** Optional color override - falls back to data color or palette */
  color?: string;
  /** Optional fill override for patterns/gradients (e.g., "url(#patternId)") */
  fill?: string;
  /** Animate the slice on mount. Default: true */
  animate?: boolean;
  /** Show glow effect on hover. Default: false */
  showGlow?: boolean;
  /**
   * Hover effect type. Default: "translate"
   * - "translate": Slice moves outward along its radial axis
   * - "grow": Slice extends its outer radius (gets longer)
   * - "none": No hover animation
   */
  hoverEffect?: PieSliceHoverEffect;
  /** Distance in pixels for hover effect (translate distance or grow amount). Defaults to PieChart's hoverOffset */
  hoverOffset?: number;
  /** Additional CSS class */
  className?: string;
}

export const PieSlice = memo(function PieSlice({
  index,
  color: colorProp,
  fill: fillProp,
  showGlow = false,
  hoverEffect = "translate",
  hoverOffset: hoverOffsetProp,
  className,
}: PieSliceProps) {
  const {
    arcs,
    innerRadius,
    outerRadius,
    cornerRadius,
    hoverOffset: contextHoverOffset,
    geometryScrubbing,
    scrubSlicePaths,
    getColor,
    getFill,
  } = usePieStable();
  const { hoveredIndex, setHoveredIndex } = usePieHover();

  const hoverOffset = hoverOffsetProp ?? contextHoverOffset;

  const arcData = arcs[index];
  if (!arcData) {
    return null;
  }

  const color = colorProp || getColor(index);
  const fill = fillProp || getFill(index);

  if (geometryScrubbing) {
    const scrubPath = scrubSlicePaths?.[index];
    if (!scrubPath) {
      return null;
    }
    return <path d={scrubPath} fill={fill} pointerEvents="none" />;
  }

  const isHovered = hoveredIndex === index;
  const isFaded = hoveredIndex !== null && hoveredIndex !== index;

  const offset = getSliceOffset(
    arcData.startAngle,
    arcData.endAngle,
    hoverEffect === "none" ? 0 : hoverOffset
  );

  const hitboxPath = arcPath(
    innerRadius,
    outerRadius,
    arcData.startAngle,
    arcData.endAngle,
    cornerRadius,
    arcData.padAngle
  );

  const grownOuterRadius =
    hoverEffect === "grow" && isHovered ? outerRadius + hoverOffset : outerRadius;
  const visiblePath =
    hoverEffect === "grow"
      ? arcPath(
          innerRadius,
          grownOuterRadius,
          arcData.startAngle,
          arcData.endAngle,
          cornerRadius,
          arcData.padAngle
        )
      : hitboxPath;

  const shouldTranslate = hoverEffect === "translate" && isHovered;

  return (
    <g className={className} style={{ cursor: "pointer" }}>
      {/* Interactive hitbox path — selects/toggles slice on click/tap */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: SVG path used as interactive slice hitbox */}
      <path
        d={hitboxPath}
        fill="transparent"
        role="button"
        tabIndex={0}
        aria-label={arcData.data.label}
        aria-pressed={isHovered}
        onClick={(e) => {
          e.stopPropagation();
          setHoveredIndex(hoveredIndex === index ? null : index);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            setHoveredIndex(hoveredIndex === index ? null : index);
          }
        }}
      />

      {/* Visible slice with deterministic CSS transform & opacity transitions */}
      <path
        d={visiblePath}
        fill={fill}
        pointerEvents="none"
        style={{
          opacity: isFaded ? 0.32 : 1,
          transform: shouldTranslate
            ? `translate(${offset.x}px, ${offset.y}px)`
            : "translate(0px, 0px)",
          filter:
            showGlow && isHovered ? `drop-shadow(0 0 12px ${color})` : "none",
          transition:
            "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out",
        }}
      />
    </g>
  );
});

PieSlice.displayName = "PieSlice";

export default PieSlice;
