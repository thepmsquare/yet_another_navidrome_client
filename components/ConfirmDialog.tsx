import { Button, Dialog, Portal, Text } from "react-native-paper";

import { useAppTheme } from "@/types";

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Reusable confirmation dialog replacing native `Alert.alert` prompts.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = "confirm",
  cancelLabel = "cancel",
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const theme = useAppTheme();

  if (!visible) return null;

  return (
    <Portal>
      <Dialog visible={visible} onDismiss={onCancel}>
        <Dialog.Title>{title}</Dialog.Title>
        <Dialog.Content>
          <Text variant="bodyMedium">{message}</Text>
        </Dialog.Content>
        <Dialog.Actions>
          <Button
            onPress={onCancel}
            accessibilityLabel={`${cancelLabel} ${title}`}
          >
            {cancelLabel}
          </Button>
          <Button
            onPress={onConfirm}
            textColor={destructive ? theme.colors.error : undefined}
            accessibilityLabel={`${confirmLabel} ${title}`}
          >
            {confirmLabel}
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

export default ConfirmDialog;
