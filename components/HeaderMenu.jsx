import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, font, hairline, radius, spacing } from "@/constants/theme";

// The three-dot button for a ScreenHeader's `right` slot. It opens a small menu
// under the header. items: [{ label, icon?, onPress }].
export default function HeaderMenu({ items }) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={12}>
        <MaterialCommunityIcons name="dots-vertical" size={24} color={colors.onPrimary} />
      </Pressable>
      <Modal
        transparent
        visible={open}
        animationType="fade"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)}>
          <View style={[styles.menu, { top: insets.top + spacing.md + 36 }]}>
            {items.map((item, i) => (
              <Pressable
                key={item.label}
                style={[styles.item, i === items.length - 1 && { borderBottomWidth: 0 }]}
                onPress={() => {
                  setOpen(false);
                  item.onPress();
                }}
              >
                {item.icon ? (
                  <MaterialCommunityIcons name={item.icon} size={20} color={colors.textSecondary} />
                ) : null}
                <Text style={styles.label}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  menu: {
    position: "absolute",
    right: spacing.lg,
    minWidth: 200,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderColor: colors.border,
    borderWidth: hairline,
    elevation: 8,
    overflow: "hidden",
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: hairline,
  },
  label: { fontSize: font.body, color: colors.text },
});
