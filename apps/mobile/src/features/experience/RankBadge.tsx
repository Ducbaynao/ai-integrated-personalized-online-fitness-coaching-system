import React, { memo, useId } from 'react';
import Svg, { Defs, G, LinearGradient, Path, Polygon, Stop } from 'react-native-svg';
import type { RankCode } from '@/services/experienceApi';

// Highlight, midtone and shadow from the approved GymStar profile medals.
const metals: Record<RankCode, [string, string, string]> = {
  BRONZE: ['#ffe1bb', '#ed9862', '#8a3726'],
  SILVER: ['#f6ffff', '#a8c9f8', '#5862ac'],
  GOLD: ['#fff7b9', '#ffc338', '#c06413'],
  PLATINUM: ['#ecfff9', '#66e1d1', '#247791'],
  DIAMOND: ['#ddfcff', '#56c9ff', '#2051c1'],
  LEGEND: ['#ffe3fd', '#f784ff', '#7435ac'],
};

const points = Array.from({ length: 10 }, (_, i) => {
  const angle = (i * 36 - 90) * Math.PI / 180;
  const radius = i % 2 ? 18 : 39;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius].join(',');
});

// Multiple badges share a document on Web. Never reuse a gradient identifier.
export const RankBadge = memo(function RankBadge({ code, width }: { code: RankCode; width: number }) {
  const id = 'medal' + useId().replace(/[^a-z0-9]/gi, '');
  const [hi, mid, low] = metals[code];
  const gradient = (part: string, stops: string[]) => (
    <LinearGradient id={id + part} x1="0%" y1="0%" x2="75%" y2="100%">
      {stops.map((stopColor, i) => <Stop key={i} offset={i / (stops.length - 1)} stopColor={stopColor} />)}
    </LinearGradient>
  );
  const rim = 'url(#' + id + 'rim)';
  const shine = 'url(#' + id + 'shine)';
  const facets = [hi, shine, mid, low, hi, mid, low, mid, shine, '#fff'];
  return (
    <Svg width={width} height={width * 148 / 188} viewBox="0 0 188 148" aria-hidden>
      <Defs>
        {gradient('rim', [hi, mid, hi, low, mid, hi])}
        {gradient('shine', [hi, '#fff', mid, low])}
        {gradient('core', ['#7760d9', '#453093', '#251856'])}
      </Defs>
      {['translate(0 0)', 'translate(188 0) scale(-1 1)'].map(transform => (
        <G key={transform} transform={transform}>
          <Path d="M6 39 L58 49 67 94 29 73Z" fill={low} />
          <Path d="M4 34 L62 46 58 66 18 55Z" fill={rim} />
          <Path d="M4 34 L62 46 52 50 18 55Z" fill={hi} />
          <Path d="M19 63 L57 72 65 94 32 82Z" fill={shine} />
          <Path d="M19 63 L57 72 55 78 32 74Z" fill={hi} />
          <Path d="M34 89 L60 95 71 115 49 106Z" fill={rim} />
        </G>
      ))}
      <Path d="M94 8 151 37 145 98 94 141 43 98 37 37Z" fill={low} />
      <Path d="M94 4 151 34 143 94 94 135 45 94 37 34Z" fill={rim} />
      <Path d="M94 4 94 20 52 43 37 34Z" fill={hi} />
      <Path d="M151 34 135 43 94 20 94 4Z M45 94 61 86 94 118 94 135Z" fill={mid} />
      <Path d="M143 94 127 86 94 118 94 135Z" fill={hi} />
      <Path d="M94 17 138 40 132 88 94 121 56 88 50 40Z" fill={'url(#' + id + 'core)'} stroke={hi} strokeWidth={2} />
      <Path d="M94 20 94 118 56 87 51 41Z" fill="#fff" opacity={0.075} />
      <G transform="translate(94 67)">
        <Polygon points={points.join(' ')} transform="translate(0 4)" fill={low} />
        {points.map((point, i) => (
          <Path key={i} d={'M0 0 L' + point + ' ' + points[(i + 1) % 10] + 'Z'} fill={facets[i]} />
        ))}
      </G>
      {[[36, 20, 8], [157, 104, 9], [29, 111, 4], [155, 18, 4]].map(([x, y, size]) => (
        <Path key={x} transform={`translate(${x} ${y}) scale(${size})`} fill="#fff"
          d="M0 -1 Q.08 -.09 .78 0 Q.08 .09 0 1 Q-.08 .09 -.78 0 Q-.08 -.09 0 -1" />
      ))}
    </Svg>
  );
});
