import { Pressable, Text, View } from '@/design-system/surfaces';
import React, { useState } from 'react';
import { Linking, StyleSheet } from 'react-native';
import { AppIcon } from '@/design-system/components/AppIcon';
import { lightSemanticColors as palette } from '@/design-system/tokens/colors';
import { fontFamily } from '@/design-system/tokens/typography';
import type { KnowledgeCitation } from '@/types/aiKnowledge';
import { safeSourceUrl } from './chatbotPresentation';

const inline = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\x60[^\x60\n]+\x60|\[[^\]\n]+\]\(https:\/\/[^\s)]+\))/gi;
const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/i;
const heading = /^#{1,6}\s+/;
const divider = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/;
const columns = (s: string) => s.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());

export function answerText(body: string) {
  return body.split(/\r?\n/).filter(line => !divider.test(line)).map(line =>
    line.replace(heading, '').replace(inline, token => {
      const match = token.match(link);
      if (match) return match[1] + ' (' + match[2] + ')';
      const edge = token.startsWith('\x60') ? 1 : 2;
      return token.slice(edge, -edge);
    })).join('\n');
}

function richLine(text: string, failed: () => void) {
  if (!text.match(inline)) return text;
  return text.split(inline).map((part, i) => {
    if (i % 2 === 0) return part;
    const match = part.match(link);
    if (match) {
      const url = safeSourceUrl(match[2]);
      return url ? <Text key={i} accessibilityRole="link" style={s.link}
        onPress={() => void Linking.openURL(url).catch(failed)}>{match[1]}</Text> : match[1];
    }
    const code = part.startsWith('\x60');
    return <Text key={i} style={code ? s.code : s.strong}>
      {code ? part.slice(1, -1) : part.slice(2, -2)}
    </Text>;
  });
}

// Render only a small, non-HTML subset. Wider tables become stacked label/value pairs.
export function ChatAnswer({ body, citations = [], streaming = false }: {
  body: string;
  citations?: KnowledgeCitation[];
  streaming?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [openFailed, setOpenFailed] = useState(false);
  const failed = () => setOpenFailed(true);
  const lines = body.trim().split(/\r?\n/);
  if (streaming) {
    // Wait for a complete table row before laying out its columns.
    const last = lines.at(-1) ?? '';
    if (last.startsWith('|') && !/\n[ \t]*$/.test(body)) lines.pop();
    if (lines.at(-1)?.startsWith('|') && !lines.at(-2)?.includes('|')) lines.pop();
  }
  const blocks: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const row = lines[i].trim();
    if (!row) continue;
    if (row.includes('|') && divider.test(lines[i + 1] ?? '')) {
      const headers = columns(row);
      const rows: string[][] = [];
      i++;
      while (lines[i+1]?.includes('|')) rows.push(columns(lines[++i]));
      const stacked = headers.length > 3 || rows.some(cells => cells.length !== headers.length);
      blocks.push(<View key={i} style={s.table}>
        {(stacked ? rows : [headers, ...rows]).map((cells, r) =>
          <View key={r} style={[s.row, stacked && {flexDirection:'column'}, !stacked && !r && s.tableHeader]}>
            {cells.map((cell, c) => <Text selectable key={c} style={[s.cell, !stacked && {flex:1}, !stacked && !r && s.strong]}>
              {stacked && headers[c] ? <Text style={s.strong}>{headers[c]} · </Text> : null}
              {richLine(cell, failed)}
            </Text>)}
          </View>)}
      </View>);
      continue;
    }
    const isTitle = heading.test(row);
    const content = row.replace(heading,'').replace(/^[-*]\s+/, '•  ');
    blocks.push(<Text key={i} selectable accessibilityRole={isTitle ? 'header' : undefined}
      style={[s.body, isTitle && s.title, i > 0 && !lines[i-1].trim() && {marginTop:6}]}>
      {richLine(content, failed)}
    </Text>);
  }
  const sources = citations.filter((item,i) => citations.findIndex(other =>
    other.sourceId === item.sourceId && other.documentId === item.documentId &&
    other.locator?.sourcePath === item.locator?.sourcePath && other.locator?.heading === item.locator?.heading &&
    other.quoteOrExcerpt === item.quoteOrExcerpt) === i);
  return <View style={{gap:4}}>
    <View style={{gap:4}} accessibilityLiveRegion={streaming ? 'none' : 'polite'}>{blocks}</View>
    {sources.length > 0 && <Pressable style={s.sources} accessibilityRole="button"
      accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)}>
      <AppIcon name="knowledge" size={17} color={palette.primary}/>
      <Text style={s.sourceTitle}>Nguồn tham khảo ({sources.length})</Text>
      <AppIcon name={expanded ? 'up' : 'down'} size={15} color={palette.textSecondary}/>
    </Pressable>}
    {expanded && sources.map((citation,index)=>{
      const url = safeSourceUrl(citation.locator?.sourcePath);
      return <View key={index} style={s.source}>
        <Text selectable style={s.sourceTitle}>{citation.locator?.heading || 'Nguồn ' + (index+1)}</Text>
        {!!citation.quoteOrExcerpt && <Text selectable style={s.cell}>{citation.quoteOrExcerpt}</Text>}
        {!!url && <Pressable style={s.sources} accessibilityRole="link"
          accessibilityLabel={'Mở nguồn tham khảo '+(index+1)} onPress={()=>void Linking.openURL(url).catch(failed)}>
          <Text style={[s.cell,s.link]}>{new URL(url).hostname}</Text>
          <AppIcon name="link" size={15} color={palette.primary}/>
        </Pressable>}
      </View>;
    })}
    {openFailed && <Text accessibilityRole="alert" style={s.cell}>Chưa mở được liên kết.</Text>}
  </View>;
}
const s = StyleSheet.create({
  body:{fontFamily:fontFamily.regular,fontWeight:'400',fontSize:16,lineHeight:25,color:palette.textPrimary},
  strong:{fontFamily:fontFamily.semiBold,fontWeight:'600'},
  code:{backgroundColor:palette.surfaceSubtle,fontSize:15},
  title:{fontFamily:fontFamily.semiBold,fontWeight:'600',fontSize:18,lineHeight:26},
  link:{color:palette.primary,textDecorationLine:'underline'},
  sources:{minHeight:44,alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:7},
  sourceTitle:{fontFamily:fontFamily.medium,fontWeight:'500',fontSize:14,lineHeight:20,color:palette.textPrimary,flexShrink:1},
  source:{gap:6,backgroundColor:palette.surfaceSubtle,padding:12,borderRadius:14},
  table:{borderWidth:1,borderColor:palette.border,borderRadius:12,overflow:'hidden'},
  row:{flexDirection:'row',gap:6,padding:10,borderBottomColor:palette.border,borderBottomWidth:StyleSheet.hairlineWidth},
  tableHeader:{backgroundColor:palette.brandSoft},
  cell:{minWidth:0,fontFamily:fontFamily.regular,fontWeight:'400',fontSize:14,lineHeight:21,color:palette.textPrimary,flexShrink:1},
});
