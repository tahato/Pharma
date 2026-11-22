import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import BottomSheet from "@/components/BottomSheet";
import Button from "@/components/Button";
import Chip from "@/components/Chip";
import TextField from "@/components/TextField";
import { colors, font, spacing } from "@/constants/theme";
import { errorText } from "@/services/errors";
import { addManualItem } from "@/services/reorder";
import { fetchSuppliers } from "@/services/suppliers";

// Adds a product to order by hand: a new product that is not in the app yet.
export default function ManualItemSheet({ visible, onClose }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [qty, setQty] = useState("1");
  const [supplierId, setSupplierId] = useState(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);

  const suppliers = useQuery({
    queryKey: ["suppliers"],
    queryFn: fetchSuppliers,
    enabled: visible,
  });

  useEffect(() => {
    if (visible) {
      setName("");
      setQty("1");
      setSupplierId(null);
      setNote("");
      setError(null);
    }
  }, [visible]);

  const save = useMutation({
    mutationFn: addManualItem,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reorder"] });
      onClose();
    },
    onError: (e) => setError(errorText(t, e)),
  });

  const submit = () => {
    const n = Number(qty);
    if (!name.trim()) return setError(t("errRequired"));
    if (!Number.isInteger(n) || n <= 0) return setError(t("errNumber"));
    setError(null);
    save.mutate({ name, quantity: n, supplierId, note });
  };

  return (
    <BottomSheet visible={visible} onClose={onClose}>
      <Text style={styles.title}>{t("addToOrder")}</Text>
      <Text style={styles.muted}>{t("addToOrderHint")}</Text>
      <TextField label={t("productName")} value={name} onChangeText={setName} />
      <TextField label={t("quantity")} value={qty} onChangeText={setQty} keyboardType="numeric" />
      {(suppliers.data?.length ?? 0) > 0 && (
        <>
          <Text style={styles.muted}>{t("supplier")}</Text>
          <View style={styles.chips}>
            <Chip label={t("noSupplier")} selected={supplierId === null} onPress={() => setSupplierId(null)} />
            {suppliers.data.map((s) => (
              <Chip
                key={s.id}
                label={s.name}
                selected={supplierId === s.id}
                onPress={() => setSupplierId(s.id)}
              />
            ))}
          </View>
        </>
      )}
      <TextField label={t("returnNote")} value={note} onChangeText={setNote} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button title={t("add")} onPress={submit} loading={save.isPending} />
      <Button title={t("cancel")} variant="secondary" onPress={onClose} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: font.title, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  error: { color: colors.danger, fontSize: font.small },
});
