import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, StyleSheet, Text } from "react-native";
import BottomSheet from "@/components/BottomSheet";
import Button from "@/components/Button";
import TextField from "@/components/TextField";
import { colors, font } from "@/constants/theme";
import { errorText } from "@/services/errors";
import { deleteSupplier, saveSupplier } from "@/services/suppliers";

// Owner only. supplier: the one to edit, or null to create a new one.
export default function SupplierSheet({ visible, supplier, onClose }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState(null);

  useEffect(() => {
    if (visible) {
      setName(supplier?.name ?? "");
      setPhone(supplier?.phone ?? "");
      setError(null);
    }
  }, [visible, supplier]);

  const done = () => {
    queryClient.invalidateQueries({ queryKey: ["suppliers"] });
    queryClient.invalidateQueries({ queryKey: ["product"] });
    queryClient.invalidateQueries({ queryKey: ["purchases"] });
    onClose();
  };

  const save = useMutation({
    mutationFn: saveSupplier,
    onSuccess: done,
    onError: (e) => setError(errorText(t, e)),
  });
  const remove = useMutation({
    mutationFn: deleteSupplier,
    onSuccess: done,
    onError: (e) => setError(errorText(t, e)),
  });

  const submit = () => {
    if (!name.trim()) return setError(t("errRequired"));
    setError(null);
    save.mutate({ id: supplier?.id, name, phone });
  };

  const confirmDelete = () =>
    Alert.alert(t("deleteSupplierAsk"), t("deleteSupplierBody"), [
      { text: t("cancel"), style: "cancel" },
      { text: t("delete"), style: "destructive", onPress: () => remove.mutate(supplier.id) },
    ]);

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>{t(supplier ? "editSupplier" : "newSupplier")}</Text>
      <TextField label={t("supplierName")} value={name} onChangeText={setName} />
      <TextField
        label={t("phone")}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title={t("save")} onPress={submit} loading={save.isPending} />
      {supplier ? (
        <Button
          title={t("delete")}
          variant="danger"
          onPress={confirmDelete}
          loading={remove.isPending}
        />
      ) : null}
      <Button title={t("cancel")} variant="secondary" onPress={onClose} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontWeight: "500", color: colors.text },
  error: { color: colors.danger, fontSize: font.small },
});
