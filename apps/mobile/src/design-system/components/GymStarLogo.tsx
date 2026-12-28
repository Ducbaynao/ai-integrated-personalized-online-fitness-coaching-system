import { Text, View } from '@/design-system/surfaces';
import { Image } from 'react-native';
import { fontFamily } from '../tokens/typography';

type LogoProps = {
  variant?: 'mark' | 'horizontal' | 'stacked';
  tone?: 'brand' | 'white';
  size?: number;
  testID?: string;
  markRef?: React.Ref<React.ComponentRef<typeof View>>;
  hideMark?: boolean;
};

export function GymStarLogo({ variant = 'horizontal', tone = 'brand', size = 28, testID, markRef, hideMark }: LogoProps) {
  const stacked = variant === 'stacked';
  const white = tone === 'white';
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="GymStar" testID={testID}
      style={{ flexDirection: stacked ? 'column' : 'row', alignItems: 'center', gap: stacked ? 8 : 6 }}>
      <View ref={markRef} collapsable={false} style={{ opacity: hideMark ? 0 : 1 }}>
        <Image accessible={false} resizeMode="contain" style={{ width: size, height: size }}
        source={white ? require('../../../assets/brand/white.png') : require('../../../assets/brand/gymstar-mark.png')} />
      </View>
      {variant !== 'mark' && (
        <Text style={{ fontFamily: fontFamily.bold, fontSize: stacked ? 32 : 24, fontWeight: '700', color: white ? '#fff' : '#25223A' }}>
          Gym<Text style={{ color: white ? '#fff' : '#7055DB' }}>Star</Text>
        </Text>
      )}
    </View>
  );
}
