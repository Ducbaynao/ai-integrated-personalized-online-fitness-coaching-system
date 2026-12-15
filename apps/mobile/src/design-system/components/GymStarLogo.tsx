import { Image, Text, View } from 'react-native';
import { fontFamily } from '../tokens/typography';

type LogoProps = {
  variant?: 'mark' | 'horizontal' | 'stacked';
  tone?: 'brand' | 'white';
  size?: number;
  testID?: string;
};

export function GymStarLogo({ variant = 'horizontal', tone = 'brand', size = 28, testID }: LogoProps) {
  const stacked = variant === 'stacked';
  const white = tone === 'white';
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="GymStar" testID={testID}
      style={{ flexDirection: stacked ? 'column' : 'row', alignItems: 'center', gap: stacked ? 8 : 6 }}>
      <Image accessible={false} resizeMode="contain" style={{ width: size, height: size }}
        source={white ? require('../../../assets/brand/white.png') : require('../../../assets/brand/gymstar-mark.png')} />
      {variant !== 'mark' && (
        <Text style={{ fontFamily: fontFamily.bold, fontSize: stacked ? 32 : 24, fontWeight: '700', color: white ? '#fff' : '#25223A' }}>
          Gym<Text style={{ color: white ? '#fff' : '#7055DB' }}>Star</Text>
        </Text>
      )}
    </View>
  );
}
