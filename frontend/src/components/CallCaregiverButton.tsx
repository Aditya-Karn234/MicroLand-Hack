import { useState } from "react";
import { Phone } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { callPhone } from "../services/nativeBridge";
import { Button, Modal } from "./ui";

/** One tap opens a large confirmation, then the phone dialer (never dials by accident). */
export function CallCaregiverButton({
  who = "caregiver",
  variant = "outline",
  label,
}: {
  who?: "caregiver" | "doctor";
  variant?: "outline" | "primary";
  label?: string;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const phone = who === "doctor" ? user?.doctor_phone : user?.emergency_phone;
  const name = who === "doctor" ? "your doctor" : user?.caregiver_name || "your caregiver";

  return (
    <>
      <Button variant={variant} full onClick={() => setOpen(true)} icon={<Phone aria-hidden className="size-6" />}>
        {label ?? (who === "doctor" ? "Call Doctor" : "Call Caregiver")}
      </Button>
      <Modal
        open={open}
        title={`Call ${name}?`}
        onClose={() => setOpen(false)}
        closeLabel="Cancel"
        footer={
          phone ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Button
                onClick={() => {
                  setOpen(false);
                  callPhone(phone);
                }}
                icon={<Phone aria-hidden className="size-6" />}
              >
                Yes, Call Now
              </Button>
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="outline" full onClick={() => setOpen(false)}>
              Okay
            </Button>
          )
        }
      >
        {phone ? (
          <p className="m-0 text-[1.25em] font-bold break-words">{phone}</p>
        ) : (
          <p className="m-0">No phone number is saved yet. Please ask your caregiver to add it in Caregiver settings.</p>
        )}
      </Modal>
    </>
  );
}
