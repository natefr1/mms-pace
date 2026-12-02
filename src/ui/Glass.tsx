import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import React from 'react';
import { Platform, StyleProp, View, ViewStyle } from 'react-native';

const liquid = Platform.OS === 'ios' && (() => { try { return isLiquidGlassAvailable(); } catch { return false; } })();

/**
 * Apple Liquid Glass on iOS 26+, frosted blur everywhere else.
 * `tint` lightly colours the glass (we use MMS bronze).
 */
export default function Glass({ style, children, tint, interactive }: {
  style?: StyleProp<ViewStyle>; children?: React.ReactNode; tint?: string; interactive?: boolean;
}) {
  if (liquid)
    return (
      <GlassView style={style} glassEffectStyle="regular" tintColor={tint} isInteractive={interactive}>
        {children}
      </GlassView>
    );
  return (
    <View style={[style, { overflow: 'hidden' }]}>
      <BlurView intensity={45} tint="dark" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      {tint ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: tint }} /> : null}
      {children}
    </View>
  );
}
