import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Toaster } from "sonner"
import { ImageStudio } from "@/components/image-studio"
import "./app/globals.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ImageStudio />
    <Toaster position="top-center" richColors />
  </StrictMode>
)
