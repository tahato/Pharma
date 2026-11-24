import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "@/components/Button";
import Card from "@/components/Card";
import KeyboardScrollView from "@/components/KeyboardScrollView";
import ScreenHeader from "@/components/ScreenHeader";
import TextField from "@/components/TextField";
import { colors, font, spacing } from "@/constants/theme";
import { useAuth } from "@/lib/auth";
import { normalizeServerUrl, testServer } from "@/lib/serverUrl";

// Where the pharmacy server is. Shown on the first launch (nothing else can work
// without it) and reachable later from the sign-in screen and Réglages.
export default function ServerScreen() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { serverUrl, session, changeServer } = useAuth();
  const [address, setAddress] = useState(serverUrl ?? "");
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null); // { ok, text }

  const check = async () => {
    const url = normalizeServerUrl(address);
    if (!url) {
      setMessage({ ok: false, text: t("serverInvalid") });
      return null;
    }
    setTesting(true);
    setMessage(null);
    const ok = await testServer(url);
    setTesting(false);
    setMessage({ ok, text: t(ok ? "serverOk" : "serverFail") });
    return ok ? url : null;
  };

  const save = async () => {
    const url = normalizeServerUrl(address);
    if (!url) return setMessage({ ok: false, text: t("serverInvalid") });
    setSaving(true);
    await changeServer(url);
    setSaving(false);
    // First launch: the route guard moves on by itself. Otherwise go back.
    if (router.canGoBack()) router.back();
  };

  const submit = () => {
    const changing = !!serverUrl && normalizeServerUrl(address) !== serverUrl;
    if (changing && session) {
      Alert.alert(t("serverTitle"), t("serverChangeWarning"), [
        { text: t("cancel"), style: "cancel" },
        { text: t("save"), onPress: save },
      ]);
    } else {
      save();
    }
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={t("serverTitle")}
        onBack={serverUrl && router.canGoBack() ? () => router.back() : undefined}
      />
      <KeyboardScrollView
        contentContainerStyle={[styles.content, { paddingBottom: spacing.xl + insets.bottom }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.intro}>{t("serverIntro")}</Text>
        <Card style={styles.card}>
          <TextField
            label={t("serverTitle")}
            placeholder={t("serverPlaceholder")}
            value={address}
            onChangeText={(v) => {
              setAddress(v);
              setMessage(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
          {message ? (
            <Text style={[styles.message, { color: message.ok ? colors.primaryDark : colors.danger }]}>
              {message.text}
            </Text>
          ) : null}
          <Button title={t("serverTest")} variant="secondary" onPress={check} loading={testing} />
          <Button title={t("save")} onPress={submit} loading={saving} />
        </Card>
      </KeyboardScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.lg },
  intro: { color: colors.textSecondary, fontSize: font.body },
  card: { padding: spacing.lg, gap: spacing.md },
  message: { fontSize: font.body },
});
