import { MaterialCommunityIcons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "@/components/Button";
import { colors, font, radius, spacing } from "@/constants/theme";

// Full-screen scanner. Calls onScanned(code) once per opening; the parent closes it.
// A code can also be typed by hand (top field), for labels that will not scan.
export default function BarcodeScanner({ visible, onScanned, onClose }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const handled = useRef(false);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    if (!visible) return;
    handled.current = false;
    setTyped("");
    if (permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [visible, permission, requestPermission]);

  const submitTyped = () => {
    const code = typed.trim();
    if (!code || handled.current) return;
    handled.current = true;
    onScanned(code);
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        {permission?.granted ? (
          <>
            <CameraView
              style={StyleSheet.absoluteFill}
              barcodeScannerSettings={{
                barcodeTypes: ["ean13", "ean8", "upc_a", "code128"],
              }}
              onBarcodeScanned={({ data }) => {
                if (handled.current) return;
                handled.current = true;
                onScanned(data);
              }}
            />
            <View style={styles.frame} pointerEvents="none" />
            <Text style={[styles.hint, { bottom: 80 + insets.bottom }]}>{t("scanHint")}</Text>
          </>
        ) : (
          <View style={styles.denied}>
            <Text style={styles.deniedText}>{t("cameraPermission")}</Text>
            <Button
              title={t("openSettings")}
              variant="secondary"
              onPress={() => Linking.openSettings()}
            />
          </View>
        )}
        <View style={[styles.typeRow, { top: insets.top + spacing.md }]}>
          <TextInput
            style={styles.typeInput}
            value={typed}
            onChangeText={setTyped}
            placeholder={t("typeCode")}
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={submitTyped}
          />
          <Pressable onPress={submitTyped} hitSlop={8} style={styles.typeOk}>
            <MaterialCommunityIcons name="check" size={22} color={colors.onPrimary} />
          </Pressable>
          <Pressable onPress={onClose} hitSlop={12}>
            <MaterialCommunityIcons name="close" size={26} color="#fff" />
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },
  typeRow: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  typeInput: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.input,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: font.body,
  },
  typeOk: {
    width: 44,
    height: 44,
    borderRadius: radius.input,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  frame: {
    position: "absolute",
    top: "30%",
    alignSelf: "center",
    width: 260,
    height: 160,
    borderWidth: 2,
    borderColor: "#fff",
    borderRadius: radius.card,
  },
  hint: {
    position: "absolute",
    bottom: 80,
    alignSelf: "center",
    color: "#fff",
    fontSize: font.body,
  },
  denied: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.lg,
    padding: spacing.xl,
  },
  deniedText: { color: "#fff", fontSize: font.body, textAlign: "center" },
});
