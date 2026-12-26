import { useEffect, useRef, useState } from "react";

const API_URL = "http://127.0.0.1:8000";

function App() {
  // Authentication
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authMode, setAuthMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [duplicateRegistered, setDuplicateRegistered] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);

  // Chat
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);

  const fileInputRef = useRef(null);
  const chatEndRef = useRef(null);
  const googleButtonRef = useRef(null);

  const imageExtensions = ["jpg", "jpeg", "png", "webp"];
  const documentExtensions = ["pdf", "docx", "xlsx", "csv", "txt"];

  // Validate an existing session when the app opens.
  useEffect(() => {
    const checkSession = async () => {
      const token = sessionStorage.getItem("access_token");

      if (!token) {
        setAuthChecking(false);
        return;
      }

      try {
        const response = await fetch(`${API_URL}/auth/me`, {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
          sessionStorage.removeItem("access_token");
          setIsAuthenticated(false);
          setCurrentUser(null);
        } else {
          const data = await response.json();
          setCurrentUser(data.user || data);
          setIsAuthenticated(true);
        }
      } catch (error) {
        console.error("Session validation error:", error);
        setAuthError("Cannot connect to the server. Make sure the backend is running.");
      } finally {
        setAuthChecking(false);
      }
    };

    checkSession();
  }, []);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  // Render the official Google Identity Services button on the auth screen.
  useEffect(() => {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId || isAuthenticated || duplicateRegistered) return;

    let scriptElement;
    let handleScriptLoad;

    const renderGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleButtonRef.current) return;

      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (googleResponse) => {
          if (!googleResponse?.credential) {
            setAuthError("Google sign-in did not return a credential. Please try again.");
            return;
          }

          setAuthError("");
          setAuthNotice("");
          setAuthLoading(true);

          try {
            const response = await fetch(`${API_URL}/auth/google`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ credential: googleResponse.credential })
            });

            if (!response.ok) throw new Error(await getErrorMessage(response));
            const data = await response.json();
            if (!data.access_token) throw new Error("Google sign-in did not return an access token.");

            sessionStorage.setItem("access_token", data.access_token);
            setCurrentUser(data.user || null);
            setIsAuthenticated(true);
            setMessages([]);
            setDuplicateRegistered(false);
          } catch (error) {
            setAuthError(error.message || "Google sign-in failed. Please try again.");
          } finally {
            setAuthLoading(false);
          }
        }
      });

      googleButtonRef.current.innerHTML = "";
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        width: Math.min(350, googleButtonRef.current.offsetWidth || 350)
      });
    };

    if (window.google?.accounts?.id) {
      renderGoogleButton();
    } else {
      scriptElement = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      if (!scriptElement) {
        scriptElement = document.createElement("script");
        scriptElement.src = "https://accounts.google.com/gsi/client";
        scriptElement.async = true;
        scriptElement.defer = true;
        document.head.appendChild(scriptElement);
      }
      handleScriptLoad = renderGoogleButton;
      scriptElement.addEventListener("load", handleScriptLoad);
    }

    return () => {
      if (scriptElement && handleScriptLoad) {
        scriptElement.removeEventListener("load", handleScriptLoad);
      }
    };
  }, [isAuthenticated, duplicateRegistered, authMode]);

  const getErrorMessage = async (response) => {
    try {
      const data = await response.json();
      if (typeof data.detail === "string") return data.detail;
      if (Array.isArray(data.detail)) {
        return data.detail.map((item) => item.msg).join(", ");
      }
      return data.message || `Request failed (${response.status})`;
    } catch {
      return `Request failed (${response.status})`;
    }
  };

  const handleAuthSubmit = async (event) => {
    event.preventDefault();
    setAuthError("");
    setAuthNotice("");

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setAuthError("Please enter your email and password.");
      return;
    }

    if (authMode === "register") {
      if (password.length < 8) {
        setAuthError("Password must contain at least 8 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setAuthError("Passwords do not match.");
        return;
      }
    }

    setAuthLoading(true);

    try {
      if (authMode === "register") {
        const response = await fetch(`${API_URL}/auth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail, password })
        });

        if (!response.ok) {
          throw new Error(await getErrorMessage(response));
        }

        setAuthMode("login");
        setPassword("");
        setConfirmPassword("");
        setAuthNotice("Account created successfully. Please log in.");
      } else {
        const response = await fetch(`${API_URL}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: cleanEmail, password })
        });

        if (!response.ok) {
          throw new Error(await getErrorMessage(response));
        }

        const data = await response.json();

        if (!data.access_token) {
          throw new Error("Login succeeded but the server did not return an access token.");
        }

        sessionStorage.setItem("access_token", data.access_token);
        setCurrentUser(data.user || { email: cleanEmail });
        setIsAuthenticated(true);
        setPassword("");
        setConfirmPassword("");
        setMessages([]);
      }
    } catch (error) {
      if (authMode === "register" && (error.message || "").toLowerCase().includes("already registered")) {
        setDuplicateRegistered(true);
        setAuthError("");
        setAuthNotice("");
        setPassword("");
        setConfirmPassword("");
      } else {
        setAuthError(error.message || "Unable to complete authentication.");
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const continueWithRegisteredAccount = () => {
    setDuplicateRegistered(false);
    setAuthMode("login");
    setPassword("");
    setAuthError("");
    setAuthNotice("This email is already registered. Enter its password to continue to your chatbot.");
  };

  const loginWithAnotherAccount = () => {
    setDuplicateRegistered(false);
    setAuthMode("login");
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setAuthError("");
    setAuthNotice("Enter the email address of another account.");
  };

  const switchAuthMode = (mode) => {
    setDuplicateRegistered(false);
    setAuthMode(mode);
    setAuthError("");
    setAuthNotice("");
    setPassword("");
    setConfirmPassword("");
  };

  const handleLogout = () => {
    sessionStorage.removeItem("access_token");
    setIsAuthenticated(false);
    setCurrentUser(null);
    setMessages([]);
    setMessage("");
    setSelectedFile(null);
    setPreview(null);
    setAuthMode("login");
    setAuthError("");
    setAuthNotice("You have been logged out.");
  };

  const getExtension = (filename) =>
    filename.split(".").pop().toLowerCase();

  const isImage = (file) =>
    imageExtensions.includes(getExtension(file.name));

  const isSupported = (file) => {
    const extension = getExtension(file.name);
    return [...imageExtensions, ...documentExtensions].includes(extension);
  };

  const handleFileSelect = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!isSupported(file)) {
      alert("Supported files: PDF, DOCX, XLSX, CSV, TXT, JPG, PNG and WEBP.");
      event.target.value = "";
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      alert("Maximum file size is 10 MB.");
      event.target.value = "";
      return;
    }

    setSelectedFile(file);

    if (isImage(file)) {
      const reader = new FileReader();
      reader.onload = () => setPreview(reader.result);
      reader.readAsDataURL(file);
    } else {
      setPreview(null);
    }
  };

  const removeFile = () => {
    setSelectedFile(null);
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const sendMessage = async () => {
    const userMessage = message.trim();
    if ((!userMessage && !selectedFile) || loading) return;

    const token = sessionStorage.getItem("access_token");
    if (!token) {
      handleLogout();
      setAuthError("Please log in to continue.");
      return;
    }

    const fileToSend = selectedFile;
    const imagePreview = preview;
    const displayMessage = userMessage || (fileToSend ? "Summarize this file." : "");

    setMessages((previous) => [
      ...previous,
      {
        id: Date.now(),
        sender: "user",
        text: displayMessage,
        fileName: fileToSend?.name,
        image: imagePreview
      }
    ]);

    setMessage("");
    setSelectedFile(null);
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setLoading(true);

    try {
      let response;

      if (fileToSend) {
        const formData = new FormData();
        formData.append("file", fileToSend);
        formData.append("message", displayMessage);

        const endpoint = isImage(fileToSend) ? "/image" : "/file";
        response = await fetch(`${API_URL}${endpoint}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData
        });
      } else {
        response = await fetch(`${API_URL}/chat`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ message: userMessage })
        });
      }

      if (response.status === 401) {
        sessionStorage.removeItem("access_token");
        setIsAuthenticated(false);
        setCurrentUser(null);
        throw new Error("Your session has expired. Please log in again.");
      }

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      const data = await response.json();
      setMessages((previous) => [
        ...previous,
        {
          id: Date.now() + 1,
          sender: "bot",
          text: data.bot_response || "No response received.",
          sources: data.sources || []
        }
      ]);
    } catch (error) {
      console.error("Chat error:", error);
      setMessages((previous) => [
        ...previous,
        {
          id: Date.now() + 1,
          sender: "bot",
          text: error.message || "Unable to connect to the AI server.",
          sources: []
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const styles = {
    app: {
      minHeight: "100vh",
      background: "#f4f6fb",
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      padding: "20px",
      fontFamily: "Arial, sans-serif"
    },
    container: {
      width: "100%",
      maxWidth: "850px",
      height: "90vh",
      minHeight: "500px",
      background: "#fff",
      borderRadius: "18px",
      display: "flex",
      flexDirection: "column",
      overflow: "hidden",
      boxShadow: "0 8px 35px rgba(0,0,0,0.08)"
    },
    header: {
      padding: "20px 25px",
      borderBottom: "1px solid #eee",
      display: "flex",
      alignItems: "center",
      gap: "12px"
    },
    logo: {
      width: "42px",
      height: "42px",
      borderRadius: "50%",
      background: "#5b5ce2",
      color: "#fff",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: "21px",
      flexShrink: 0
    },
    title: { margin: 0, fontSize: "19px", color: "#222" },
    subtitle: { margin: "4px 0 0", fontSize: "12px", color: "#888" },
    chatArea: {
      flex: 1,
      padding: "25px",
      overflowY: "auto",
      display: "flex",
      flexDirection: "column",
      gap: "18px"
    },
    welcome: { textAlign: "center", margin: "auto", color: "#777" },
    messageRow: {
      display: "flex",
      flexDirection: "column",
      maxWidth: "85%",
      gap: "7px"
    },
    userRow: { alignSelf: "flex-end", alignItems: "flex-end" },
    botRow: { alignSelf: "flex-start", alignItems: "flex-start" },
    userBubble: {
      background: "#5b5ce2",
      color: "#fff",
      padding: "13px 17px",
      borderRadius: "16px 16px 3px 16px",
      whiteSpace: "pre-wrap",
      lineHeight: "1.5",
      overflowWrap: "anywhere"
    },
    botBubble: {
      background: "#f0f1f5",
      color: "#222",
      padding: "13px 17px",
      borderRadius: "16px 16px 16px 3px",
      whiteSpace: "pre-wrap",
      lineHeight: "1.6",
      overflowWrap: "anywhere"
    },
    image: {
      maxWidth: "220px",
      maxHeight: "220px",
      objectFit: "cover",
      borderRadius: "12px",
      marginBottom: "8px"
    },
    sources: { fontSize: "12px", color: "#666", marginTop: "8px" },
    sourceLink: {
      display: "block",
      color: "#5555c8",
      marginTop: "5px",
      overflowWrap: "anywhere"
    },
    loading: { color: "#888", fontSize: "14px", padding: "10px" },
    inputArea: {
      padding: "15px 20px",
      borderTop: "1px solid #eee",
      background: "#fff"
    },
    previewArea: {
      display: "flex",
      alignItems: "center",
      gap: "10px",
      marginBottom: "12px",
      background: "#f6f6fa",
      padding: "10px",
      borderRadius: "10px"
    },
    previewImage: {
      width: "60px",
      height: "60px",
      objectFit: "cover",
      borderRadius: "8px"
    },
    fileIcon: {
      width: "45px",
      height: "45px",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      background: "#e6e7ff",
      borderRadius: "8px",
      fontSize: "22px"
    },
    removeButton: {
      marginLeft: "auto",
      border: "none",
      background: "#ffe5e5",
      color: "#d33",
      borderRadius: "50%",
      width: "27px",
      height: "27px",
      cursor: "pointer"
    },
    inputRow: { display: "flex", alignItems: "center", gap: "10px" },
    input: {
      flex: 1,
      minWidth: 0,
      border: "1px solid #ddd",
      borderRadius: "12px",
      padding: "14px",
      fontSize: "14px",
      outline: "none"
    },
    iconButton: {
      border: "none",
      background: "#f0f1f5",
      borderRadius: "10px",
      width: "45px",
      height: "45px",
      fontSize: "20px",
      cursor: "pointer"
    },
    sendButton: {
      border: "none",
      background: "#5b5ce2",
      color: "#fff",
      borderRadius: "10px",
      padding: "0 20px",
      height: "45px",
      fontSize: "14px",
      cursor: "pointer"
    }
  };

  if (authChecking) {
    return (
      <div style={styles.app}>
        <div style={{ color: "#666" }}>Checking your login session...</div>
      </div>
    );
  }

  // Existing-account message shown when registration returns HTTP 409.
  if (!isAuthenticated && duplicateRegistered) {
    return (
      <div style={{
        minHeight: "100vh",
        padding: "24px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "Arial, sans-serif",
        background: "linear-gradient(135deg, #f4f2ff 0%, #eef1ff 55%, #fafaff 100%)"
      }}>
        <div style={{
          width: "100%",
          maxWidth: "430px",
          background: "#fff",
          borderRadius: "22px",
          padding: "38px",
          boxSizing: "border-box",
          boxShadow: "0 18px 55px rgba(54, 47, 120, 0.12)",
          textAlign: "center"
        }}>
          <div style={{ fontSize: "42px", marginBottom: "12px" }}>✓</div>
          <h1 style={{ color: "#20213a", fontSize: "25px", margin: "0 0 10px" }}>
            You're already registered!
          </h1>
          <p style={{ color: "#77788b", fontSize: "14px", lineHeight: 1.6, margin: "0 0 8px" }}>
            An account with this email address already exists.
          </p>
          <p style={{ color: "#5555c8", fontSize: "13px", fontWeight: "bold", margin: "0 0 24px", overflowWrap: "anywhere" }}>
            {email.trim().toLowerCase()}
          </p>
          <button
            type="button"
            onClick={continueWithRegisteredAccount}
            style={{
              width: "100%", border: "none", borderRadius: "11px", padding: "14px",
              background: "#5b5ce2", color: "#fff", fontSize: "15px", fontWeight: "bold",
              cursor: "pointer", marginBottom: "12px"
            }}
          >
            Continue to Chatbot
          </button>
          <button
            type="button"
            onClick={loginWithAnotherAccount}
            style={{
              width: "100%", border: "1px solid #dedff0", borderRadius: "11px", padding: "14px",
              background: "#fff", color: "#5555c8", fontSize: "14px", fontWeight: "bold", cursor: "pointer"
            }}
          >
            Login with another account
          </button>
        </div>
      </div>
    );
  }

  // Login / Sign-up screen
  if (!isAuthenticated) {
    return (
      <div style={{
        minHeight: "100vh",
        padding: "24px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "Arial, sans-serif",
        background: "linear-gradient(135deg, #f4f2ff 0%, #eef1ff 55%, #fafaff 100%)"
      }}>
        <div style={{
          width: "100%",
          maxWidth: "430px",
          background: "#fff",
          borderRadius: "22px",
          padding: "38px",
          boxSizing: "border-box",
          boxShadow: "0 18px 55px rgba(54, 47, 120, 0.12)"
        }}>
          <div style={{
            width: "54px",
            height: "54px",
            borderRadius: "16px",
            background: "#5b5ce2",
            color: "#fff",
            display: "grid",
            placeItems: "center",
            fontSize: "27px",
            marginBottom: "22px"
          }}>✦</div>

          <div style={{ color: "#5b5ce2", fontSize: "12px", fontWeight: "bold", letterSpacing: "1.5px", textTransform: "uppercase" }}>
            MY AI ASSISTANT
          </div>
          <h1 style={{ color: "#20213a", fontSize: "29px", margin: "9px 0 8px" }}>
            {authMode === "login" ? "Welcome back" : "Create your account"}
          </h1>
          <p style={{ color: "#77788b", fontSize: "14px", lineHeight: 1.6, margin: "0 0 25px" }}>
            {authMode === "login"
              ? "Sign in to continue to your personal AI assistant."
              : "Sign up to get started with your personal AI assistant."}
          </p>

          <div style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "5px",
            padding: "5px",
            background: "#f3f3fa",
            borderRadius: "11px",
            marginBottom: "22px"
          }}>
            {["login", "register"].map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => switchAuthMode(mode)}
                style={{
                  border: "none",
                  borderRadius: "8px",
                  padding: "11px",
                  cursor: "pointer",
                  fontWeight: "bold",
                  background: authMode === mode ? "#fff" : "transparent",
                  color: authMode === mode ? "#5555d8" : "#777",
                  boxShadow: authMode === mode ? "0 2px 8px rgba(0,0,0,0.06)" : "none"
                }}
              >
                {mode === "login" ? "Login" : "Sign Up"}
              </button>
            ))}
          </div>

          {authError && (
            <div role="alert" style={{
              background: "#fff0f0",
              border: "1px solid #ffd5d5",
              color: "#b42318",
              padding: "11px 12px",
              borderRadius: "9px",
              fontSize: "13px",
              marginBottom: "15px"
            }}>{authError}</div>
          )}

          {authNotice && (
            <div role="status" style={{
              background: "#effaf2",
              border: "1px solid #ccebd4",
              color: "#24733b",
              padding: "11px 12px",
              borderRadius: "9px",
              fontSize: "13px",
              marginBottom: "15px"
            }}>{authNotice}</div>
          )}

          <form onSubmit={handleAuthSubmit}>
            <label htmlFor="auth-email" style={authLabelStyle}>Email address</label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              style={authInputStyle}
            />

            <label htmlFor="auth-password" style={authLabelStyle}>Password</label>
            <input
              id="auth-password"
              type="password"
              autoComplete={authMode === "login" ? "current-password" : "new-password"}
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={authMode === "register" ? 8 : undefined}
              style={authInputStyle}
            />

            {authMode === "register" && (
              <>
                <label htmlFor="auth-confirm-password" style={authLabelStyle}>Confirm password</label>
                <input
                  id="auth-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                  style={authInputStyle}
                />
              </>
            )}

            <button
              type="submit"
              disabled={authLoading}
              style={{
                width: "100%",
                border: "none",
                borderRadius: "11px",
                padding: "14px",
                marginTop: "9px",
                background: authLoading ? "#9999e8" : "#5b5ce2",
                color: "#fff",
                fontSize: "15px",
                fontWeight: "bold",
                cursor: authLoading ? "not-allowed" : "pointer",
                boxShadow: "0 7px 17px rgba(91, 92, 226, 0.22)"
              }}
            >
              {authLoading
                ? "Please wait..."
                : authMode === "login" ? "Login to your account" : "Create account"}
            </button>
          </form>

          <div style={{ display: "flex", alignItems: "center", gap: "12px", margin: "20px 0 14px", color: "#a0a0ae", fontSize: "12px" }}>
            <span style={{ flex: 1, height: "1px", background: "#ececf2" }} />
            OR
            <span style={{ flex: 1, height: "1px", background: "#ececf2" }} />
          </div>
          <div ref={googleButtonRef} style={{ display: "flex", justifyContent: "center", minHeight: "42px" }} />
          {!import.meta.env.VITE_GOOGLE_CLIENT_ID && (
            <p style={{ color: "#a05a00", fontSize: "11px", textAlign: "center", margin: "8px 0 0" }}>
              Google sign-in needs a Google OAuth Client ID in frontend/.env.
            </p>
          )}

          <p style={{ textAlign: "center", color: "#9292a2", fontSize: "12px", margin: "23px 0 0" }}>
            Your AI workspace · Secure account access
          </p>
        </div>
      </div>
    );
  }

  // Authenticated chatbot
  return (
    <div style={styles.app}>
      <div style={styles.container}>
        <div style={styles.header}>
          <div style={styles.logo}>✦</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={styles.title}>My AI Assistant</h2>
            <p style={styles.subtitle}>Text · Images · PDF · Word · Excel · Resume</p>
          </div>
          <button
            onClick={handleLogout}
            style={{
              border: "1px solid #e5e5ef",
              background: "#fff",
              color: "#5555c8",
              borderRadius: "9px",
              padding: "9px 13px",
              cursor: "pointer",
              fontWeight: "bold"
            }}
          >
            Logout
          </button>
        </div>

        <div style={styles.chatArea}>
          {messages.length === 0 && (
            <div style={styles.welcome}>
              <h2>Hello! 👋</h2>
              <p>How can I help you today?</p>
              <p>Upload a document, resume, spreadsheet or image.</p>
            </div>
          )}

          {messages.map((chat) => (
            <div
              key={chat.id}
              style={{
                ...styles.messageRow,
                ...(chat.sender === "user" ? styles.userRow : styles.botRow)
              }}
            >
              <strong style={{ fontSize: "12px", color: "#888" }}>
                {chat.sender === "user" ? "You" : "AI Assistant"}
              </strong>

              <div style={chat.sender === "user" ? styles.userBubble : styles.botBubble}>
                {chat.image && <img src={chat.image} alt="Uploaded" style={styles.image} />}
                {chat.fileName && (
                  <div style={{ marginBottom: "8px", fontSize: "13px" }}>
                    📎 {chat.fileName}
                  </div>
                )}
                <div>{chat.text}</div>

                {chat.sources?.length > 0 && (
                  <div style={styles.sources}>
                    <strong>Sources:</strong>
                    {chat.sources.map((source, index) => (
                      <a
                        key={index}
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={styles.sourceLink}
                      >
                        {source.title || source.url}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {loading && (
            <div style={styles.loading}>
              AI is reading your file or preparing a response...
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div style={styles.inputArea}>
          {selectedFile && (
            <div style={styles.previewArea}>
              {preview ? (
                <img src={preview} alt="Preview" style={styles.previewImage} />
              ) : (
                <div style={styles.fileIcon}>📄</div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: "13px", fontWeight: "bold" }}>{selectedFile.name}</div>
                <div style={{ fontSize: "11px", color: "#888" }}>
                  {(selectedFile.size / 1024).toFixed(1)} KB
                </div>
              </div>
              <button onClick={removeFile} style={styles.removeButton} title="Remove file">×</button>
            </div>
          )}

          <div style={styles.inputRow}>
            <button
              style={styles.iconButton}
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              title="Upload a file"
            >📎</button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.webp"
              onChange={handleFileSelect}
              style={{ display: "none" }}
            />

            <input
              type="text"
              placeholder={selectedFile ? "Ask a question about your file..." : "Type your message..."}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              onKeyDown={handleKeyDown}
              style={styles.input}
              disabled={loading}
            />

            <button
              onClick={sendMessage}
              disabled={loading || (!message.trim() && !selectedFile)}
              style={{
                ...styles.sendButton,
                opacity: loading || (!message.trim() && !selectedFile) ? 0.5 : 1
              }}
            >
              {loading ? "..." : "Send ➤"}
            </button>
          </div>

          <div style={{
            fontSize: "11px",
            color: "#999",
            marginTop: "9px",
            textAlign: "center"
          }}>
            PDF, DOCX, XLSX, CSV, TXT, JPG, PNG and WEBP · Max 10 MB
          </div>
        </div>
      </div>
    </div>
  );
}

const authLabelStyle = {
  display: "block",
  color: "#37384d",
  fontSize: "13px",
  fontWeight: "bold",
  marginBottom: "8px"
};

const authInputStyle = {
  width: "100%",
  boxSizing: "border-box",
  border: "1px solid #e1e2ed",
  borderRadius: "10px",
  padding: "13px 14px",
  fontSize: "14px",
  outline: "none",
  marginBottom: "18px",
  background: "#fff"
};

export default App;
