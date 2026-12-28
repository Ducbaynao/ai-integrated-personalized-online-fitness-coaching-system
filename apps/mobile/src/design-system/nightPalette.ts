import { darkSemanticColors as dark } from './tokens/colors';

// Legacy screens also supply inline light colours. Resolve those by their role,
// without changing the shared StyleSheet objects or the values used for print.
const surfaces: Record<string,string> = {
  '#F6F5FB':dark.canvas, '#F6F6FC':dark.surfaceSubtle, '#F3F2F9':dark.surfaceSubtle,
  '#E3E4E9':'#242638', '#E7DDDF':'#382D39', '#FFF0F1':'#462433',
  '#F4EFFC':'#292743', '#E9DFF9':'#39305B', '#FEE2E2':dark.dangerSurface,
  '#FFFFFF':dark.surface, '#FAF9FD':dark.canvas, '#F8F8FD':dark.canvas,
  '#F0F2F7':dark.surfaceSubtle, '#F4F1FF':dark.brandSoft, '#E9E0FF':dark.aiSurface,
  '#DDF7EA':dark.successSurface,'#FFF3D6':dark.warningSurface,'#FFE2E3':dark.dangerSurface,
  '#ABF2D9':'#86EBD6', '#EFFAF6':'#163636', '#FFF4E6':'#382B23',
  '#EEEDF3':dark.border,'#CBD1DC':dark.borderStrong,
};
const accents: Record<string,string> = {
  '#3B4252':'#E0E2F3', '#564C6C':'#F6F5FF', '#423A5C':'#E3E1FA',
  '#625D76':'#C9C9E1', '#615B73':'#D8D6EF', '#66647A':'#C3C4DE',
  '#706B86':'#BDC0DA', '#5C606D':'#AFB3CF', '#80565E':'#EBBFCB',
  '#7050D9':'#C2AFFF', '#159C91':'#62E3CA', '#2F9F96':'#62E3CA',
  '#CE3345':'#FFA1AE', '#9C622D':'#FFBF85', '#08746D':'#71E6D0',
  '#194C48':'#194C48', '#897B95':'#D7D3EC',
  '#7055DB':'#B6A3FF','#6043CD':'#B6A3FF','#5B3DD0':'#B6A3FF','#6946DE':'#B6A3FF',
  '#777488':dark.textSecondary,'#8E95A5':dark.textSecondary,'#746F8A':'#ABA8C8',
  '#696785':dark.textSecondary,'#159A61':dark.successText,'#087869':dark.successText,
  '#D88800':dark.warningText,'#D9434E':dark.dangerText,'#B82E38':dark.dangerText,
};
const gradient: Record<string,string> = {
  '#633DD0':'#37216C','#886AE3':'#513693','#F6F5FB':dark.canvas,
  '#5233BE':'#271957','#7353E5':'#472994','#8871ED':'#5738B3',
  '#7055DB':'#37216C','#7657DD':'#472994','#AA94EB':'#302552','#E5DCF8':'#18172A',
  '#D4C5FF':'#392C6B','#F6E8FF':'#292440','#C1CFFF':'#252E56',
};

export function nightColor(value:string, role:'ink'|'surface'|'border'|'gradient'='ink'):string {
  // CSS functional colours also occur in chart labels and animated styles.
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([.\d]+))?\s*\)$/i.exec(value);
  if (rgb) {
    const bytes = rgb.slice(1,4).map(Number);
    if (rgb[4] !== undefined) bytes.push(Math.round(Number(rgb[4])*255));
    if (bytes.some(v=>!Number.isFinite(v)||v>255)) return value;
    value = '#' + bytes.map(v=>v.toString(16).padStart(2,'0')).join('');
  }
  if (value === 'white') value='#FFFFFF';
  if (value === 'black') value='#000000';
  if (!/^#([a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(value)) return value;
  const hex = value.length<=5 ? value.replace(/[a-f\d]/gi,c=>c+c).toUpperCase() : value.toUpperCase();
  const key=hex.slice(0,7);
  const alpha=hex.slice(7);
  if (role==='gradient' && gradient[key]) return gradient[key]+alpha;
  const r=parseInt(key.slice(1,3),16), g=parseInt(key.slice(3,5),16), b=parseInt(key.slice(5),16);
  const low=Math.min(r,g,b), high=Math.max(r,g,b);
  if (role==='ink') {
    if (key==='#BABBD2' || key==='#6CE4CB' || key==='#FFB879' || key==='#FF94A2') return value;
    if (accents[key]) return accents[key]+alpha;
    if (low>=160 || (high>=210 && low>=140)) return value;
    if (high-low<48 && b>=g && b>=r) return (high<100 ? '#F5F4FF':dark.textSecondary)+alpha;
    if (high<86 || high-low<35) return (high<98 ? '#F5F4FF':dark.textSecondary)+alpha;
    if (r>g && r>b) return (g>b+25?dark.warningText:dark.dangerText)+alpha;
    if (g>b) return dark.successText+alpha;
    return (g>r+35?'#91C7FF':'#B6A3FF')+alpha;
  }
  if (alpha && parseInt(alpha,16)<128) return value;
  if (role==='border' && ['#7055DB','#7050D9','#6946DE','#B9A1FF'].includes(key)) return '#AD97FF'+alpha;
  if (role==='border' && key==='#F59AA5') return '#E78A9D'+alpha;
  if (role==='border' && low>=160) return (low>=218?'#303148':'#494B66')+alpha;
  if (surfaces[key]) return surfaces[key]+alpha;
  if (low>=160 && high>=205) {
    if (high-low<14) return (low>=245?dark.canvas:dark.surfaceSubtle)+alpha;
    if (r>b && r>g) return (g>b?dark.warningSurface:dark.dangerSurface)+alpha;
    return (g>b ? dark.successSurface : dark.brandSoft)+alpha;
  }
  return value;
}

type Style = Record<string,unknown>;
function convert(style:Style) {
  let next:Style|undefined;
  for(const key of Object.keys(style)) {
    const v=style[key];
    if(typeof v!=='string') continue;
    let color=v;
    if(key==='color'||key==='tintColor'||key==='textDecorationColor') color=nightColor(v);
    else if(key==='backgroundColor') {
      // A small dot, tick or swatch is foreground data, not a panel.
      const mark = typeof style.width==='number' && typeof style.height==='number'
        && Math.min(style.width,style.height)<=6;
      color = mark ? v : nightColor(v,'surface');
    }
    else if(key.startsWith('border') && key.endsWith('Color')) color=nightColor(v,'border');
    else if(key==='backgroundImage') color=v.replace(/#[a-f0-9]{6,8}/gi,x=>nightColor(x,'gradient'));
    if(color!==v) { next ??= {...style}; next[key]=color; }
  }
  return next??style;
}
const cache=new WeakMap<Style,Style>();
export function nightStyle(style:unknown):unknown {
  if (Array.isArray(style)) return style.map(nightStyle);
  if (!style || typeof style!=='object') return style;
  const source=style as Style;
  const hit=cache.get(source);
  if(hit) return hit;
  const result=convert(source);
  cache.set(source,result);
  return result;
}
