import { Text, View } from '@/design-system/surfaces';
import moment from 'moment-timezone';

import { getSemanticColors } from '@/design-system/tokens/colors';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function ProposalDate({start, zone}: {start?: string; zone?: string | null}) {
  const theme = getSemanticColors(useColorScheme() === 'dark');
  if (!start) return null;
  const date = zone && moment.tz.zone(zone) ? moment.tz(start, zone) : moment.utc(start);
  if (!date.isValid()) return null;
  return <View style={{backgroundColor:theme.brandSoft, borderRadius:12, paddingVertical:8, width:44, alignItems:'center'}}>
    <Text style={{color:theme.primary, fontSize:12}}>{date.day() ? 'T' + (date.day()+1) : 'CN'}</Text>
    <Text style={{color:theme.primary, fontSize:18, fontWeight:'700'}}>{date.format('DD')}</Text>
  </View>;
}
