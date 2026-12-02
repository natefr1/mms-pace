import React, { createContext, useContext } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C } from '../theme';

/** When a page sits under its own header (e.g. the Me tabs), the header already handled the notch. */
export const UnderHeader = createContext(false);

/** Full-screen page over the map: Rods-style dark page, room at the bottom for the nav pill */
export default function Screen({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const under = useContext(UnderHeader);
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: under ? 14 : insets.top + 18, paddingHorizontal: 16, paddingBottom: insets.bottom + 120 }}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </View>
  );
}
