"""Texts of the content the server owns, by language other than English: API error messages,
category names, the daily themes and the badges.

English is the source of truth and lives in server.py (the exact text of each error, the
CATEGORIES list, MISSIONS and BADGES). Here, each language adds its own block; a text that is
not listed falls back to English. See i18n.py for how to add a language.

Spanish: neutral (Spain + Latin America), "tú", sentence case. "Me pasa" is the Spanish for the
"I Relate" button. Frikt/Frikts is never translated.
"""
import re

# ---------- API error messages (shown to people in the app and on the website) ----------
# The key is the exact English message in server.py.
ERRORS = {
    "es": {
        # Limits
        "Too many requests. Try again later.": "Demasiadas solicitudes. Inténtalo de nuevo más tarde.",
        "Too many wrong codes. Try again later.": "Demasiados códigos incorrectos. Inténtalo de nuevo más tarde.",
        "Too many new visitors from this network. Try again later.": "Demasiadas visitas nuevas desde esta red. Inténtalo de nuevo más tarde.",
        "Too many sign-in attempts. Try again later.": "Demasiados intentos de inicio de sesión. Inténtalo de nuevo más tarde.",
        "Maximum 10 Frikts per day allowed": "Máximo 10 Frikts al día.",
        "You've reached today's limit. Try again tomorrow.": "Has llegado al límite de hoy. Inténtalo de nuevo mañana.",
        "You've reached today's limit. Get the app to keep posting.": "Has llegado al límite de hoy. Descarga la app para seguir publicando.",
        # Account and sign-in
        "Not authenticated": "Necesitas iniciar sesión.",
        "Your account has been suspended": "Tu cuenta está suspendida.",
        "Account banned": "Esta cuenta está bloqueada.",
        "Admin access required": "Se necesita acceso de administración.",
        "Use at least 6 characters for your password": "Usa al menos 6 caracteres para tu contraseña.",
        "Invalid email format": "El formato del correo no es válido.",
        "Email already registered": "Ese correo ya está registrado.",
        "Invalid email or password": "Correo o contraseña incorrectos.",
        "This sign-in method is not configured yet": "Este método de inicio de sesión aún no está disponible.",
        "Invalid sign-in token": "El inicio de sesión no es válido. Inténtalo de nuevo.",
        "Sign-in is temporarily unavailable. Please try again.": "El inicio de sesión no está disponible ahora mismo. Inténtalo de nuevo.",
        "We couldn't get a verified email from your account. Please use email sign-up.": "No hemos podido obtener un correo verificado de tu cuenta. Regístrate con tu correo.",
        "User not found": "Usuario no encontrado.",
        "Password must be at least 6 characters": "La contraseña debe tener al menos 6 caracteres.",
        "New password must be at least 6 characters": "La contraseña nueva debe tener al menos 6 caracteres.",
        "Current password is incorrect": "La contraseña actual no es correcta.",
        "Your account uses Apple or Google sign-in, so it has no password to change.": "Tu cuenta usa el inicio de sesión con Apple o Google, así que no tiene contraseña que cambiar.",
        "Your account has no email address": "Tu cuenta no tiene correo.",
        "Invalid or expired code": "Código no válido o caducado.",
        "Save your account to create a community": "Guarda tu cuenta para crear una comunidad.",
        # Profile
        "Name must be 2-20 characters": "El nombre debe tener entre 2 y 20 caracteres.",
        "Name must contain at least one letter or number": "El nombre debe incluir al menos una letra o un número.",
        "Name already taken": "Ese nombre ya está en uso.",
        "Invalid avatar URL. Please upload a photo instead.": "Esa foto de perfil no es válida. Sube una foto.",
        "File must be an image": "El archivo debe ser una imagen.",
        "File too large (max 2MB)": "El archivo es demasiado grande (máximo 2 MB).",
        "Failed to upload image": "No se pudo subir la imagen.",
        "Invalid base64 image": "La imagen no es válida.",
        "Cannot follow yourself": "No puedes seguir tu propio perfil.",
        "Already following this user": "Ya sigues a esta persona.",
        "Not following this user": "No sigues a esta persona.",
        "Cannot block yourself": "No puedes bloquear tu propio perfil.",
        "Block not found": "No se encontró el bloqueo.",
        "Cannot interact with this user": "No puedes interactuar con esta persona.",
        # Frikts and comments
        "Frikt doesn't allow slurs, hate or explicit language. Please rephrase it.": "En Frikt no se permiten insultos graves, odio ni lenguaje explícito. Reformúlalo, por favor.",
        "Title must have at least 10 non-whitespace characters": "El título debe tener al menos 10 caracteres (sin contar espacios).",
        "Please write at least 10 characters": "Escribe al menos 10 caracteres.",
        "Write at least 2 characters": "Escribe al menos 2 caracteres.",
        "Problem not found": "Frikt no encontrado.",
        "Frikt not found": "Frikt no encontrado.",
        "Frikt not found in this community": "No se encontró el Frikt en esta comunidad.",
        "Not authorized to edit this problem": "No puedes editar este Frikt.",
        "Not authorized to delete this problem": "No puedes eliminar este Frikt.",
        "You already posted this Frikt.": "Ya has publicado este Frikt.",
        "Cannot relate to your own post": "No puedes decir «me pasa» en tu propio Frikt.",
        "You can't relate to your own Frikt": "No puedes decir «me pasa» en tu propio Frikt.",
        "Only community members can relate to local frikts": "Solo los miembros de la comunidad pueden decir «me pasa» en sus Frikts.",
        "Already related to this problem": "Ya has dicho «me pasa» en este Frikt.",
        "Not related to this problem": "Aún no has dicho «me pasa» en este Frikt.",
        "Not related to this Frikt": "Aún no has dicho «me pasa» en este Frikt.",
        "Parent comment not found": "No se encontró el comentario al que respondes.",
        "This comment is no longer available": "Este comentario ya no está disponible.",
        "Parent comment belongs to a different Frikt": "El comentario al que respondes es de otro Frikt.",
        "Comment not found": "Comentario no encontrado.",
        "Already marked as helpful": "Ya lo marcaste como útil.",
        "Not marked as helpful": "No estaba marcado como útil.",
        "You can only edit your own comments": "Solo puedes editar tus propios comentarios.",
        "You can only delete your own comments": "Solo puedes eliminar tus propios comentarios.",
        # Reports
        "Invalid report reason": "El motivo del reporte no es válido.",
        "You already reported this": "Ya has reportado esto.",
        "Cannot report yourself": "No puedes reportar tu propio perfil.",
        "You already reported this user": "Ya has reportado a esta persona.",
        "Report not found": "Reporte no encontrado.",
        # Communities
        "Community not found": "Comunidad no encontrada.",
        "Choose to print it yourself or ask us to print it": "Elige si lo imprimes tú o si quieres que lo imprimamos nosotros.",
        "Please accept that we create a free account with this email": "Acepta que creemos una cuenta gratuita con este correo.",
        "Please fill in the delivery address": "Rellena la dirección de entrega.",
        "Print request not found": "No se encontró la petición de impresión.",
        "This link has expired. Ask for a new one.": "Este enlace ha caducado. Pide uno nuevo.",
        "Too many requests. Please try again in a moment.": "Demasiadas peticiones. Inténtalo de nuevo en un momento.",
        "Add the name to show on the community": "Añade el nombre que se mostrará en la comunidad.",
        "Not found": "No encontrado.",
        "This community doesn't need a request": "Esta comunidad no necesita solicitud.",
        "This person was removed from the community": "Esta persona fue expulsada de la comunidad.",
        "Enter this community's access code first": "Primero introduce el código de acceso de esta comunidad.",
        "You must join a community to post locally": "Únete a una comunidad para publicar en ella.",
        "You can only post to your own community": "Solo puedes publicar en tu propia comunidad.",
        "community_id is required for local feed": "Falta indicar la comunidad.",
        "Invalid community code": "Código de comunidad no válido.",
        "You are already a member of this community": "Ya eres miembro de esta comunidad.",
        "You are not in any community": "No estás en ninguna comunidad.",
        "This access code is already used by another community": "Este código de acceso ya lo usa otra comunidad.",
        "Access code must be 4-32 characters: letters, numbers and underscore": "El código de acceso debe tener de 4 a 32 caracteres: letras, números y guion bajo.",
        "Only the community owner can do this": "Solo quien gestiona la comunidad puede hacer esto.",
        "Name must be at least 3 characters": "El nombre debe tener al menos 3 caracteres.",
        "Visibility must be public, unlisted or private": "La visibilidad debe ser pública, no listada o privada.",
        "Who can read must be everyone or owner": "Quién puede leer debe ser todo el mundo o solo quien gestiona la comunidad.",
        "This link is already taken": "Este enlace ya está en uso.",
        "Link must be 3-40 characters: lowercase letters, numbers and hyphens": "El enlace debe tener de 3 a 40 caracteres: minúsculas, números y guiones.",
        "This link is reserved. Please choose another one": "Este enlace está reservado. Elige otro.",
        "You were removed from this community": "Te han quitado de esta comunidad.",
        "Invalid access code": "Código de acceso no válido.",
        "This community is not in your list": "Esta comunidad no está en tu lista.",
        "You can't remove the owner": "No puedes quitar a quien gestiona la comunidad.",
        "You already have a pending request for this community": "Ya tienes una solicitud pendiente para esta comunidad.",
        "You can't post in Frikt communities anymore": "Ya no puedes publicar en comunidades de Frikt.",
        "This is a private Frikt community. Enter the access code.": "Esta es una comunidad privada de Frikt. Introduce el código de acceso.",
        "This invite link has expired. Ask for a new one or enter the code.": "Este enlace de invitación ha caducado. Pide uno nuevo o introduce el código.",
        "You can't post in this community anymore": "Ya no puedes publicar en esta comunidad.",
        "You can't take part in this community anymore": "Ya no puedes participar en esta comunidad.",
        "Only private communities need this": "Esto solo hace falta en comunidades privadas.",
        "Request not found": "Solicitud no encontrada.",
        "Join request not found": "Solicitud de unión no encontrada.",
        # Email updates and keeping what you posted as a guest
        "Post something first, then we can tell you when people relate": "Publica algo primero y así podremos avisarte cuando a alguien le pase lo mismo.",
        "Email updates aren't available right now": "Los avisos por correo no están disponibles ahora mismo.",
        "We already sent a confirmation to that address. Check your inbox and spam folder.": "Ya enviamos una confirmación a ese correo. Revisa tu bandeja de entrada y la carpeta de spam.",
        "We couldn't send the email. Try again later.": "No hemos podido enviar el correo. Inténtalo de nuevo más tarde.",
        "This link has expired. Ask for a new one from the page where you posted.": "Este enlace ha caducado. Pide uno nuevo desde la página donde publicaste.",
        "Invalid link": "Enlace no válido.",
        "Nothing to keep yet": "Aún no hay nada que guardar.",
        "This link has expired": "Este enlace ha caducado.",
        "Nothing to keep": "No hay nada que guardar.",
        "These frikts were already moved to another account": "Estos Frikts ya se pasaron a otra cuenta.",
        "These frikts can't be moved": "Estos Frikts no se pueden mover.",
        # Admin
        "Title must be 50 characters or less": "El título debe tener 50 caracteres o menos.",
        "Body must be 150 characters or less": "El texto debe tener 150 caracteres o menos.",
        "Title and body are required": "Hacen falta el título y el texto.",
        "No users with push notifications enabled": "Nadie tiene las notificaciones activadas.",
        "Primary problem not found": "No se encontró el Frikt principal.",
        "Cannot ban an admin user": "No se puede bloquear a un administrador.",
        "Cannot shadowban an admin user": "No se puede aplicar shadowban a un administrador.",
        "No settings to update": "No hay ajustes que actualizar.",
        "Feedback not found": "Feedback no encontrado.",
        "Please provide at least one code": "Indica al menos un código.",
        "A community with one of these codes already exists": "Ya existe una comunidad con uno de estos códigos.",
    },
}

# Stable codes for the messages apps and the website have to recognise whatever the language
# (the text of `detail` is translated, the `code` never changes). Sent next to `detail`.
ERROR_CODES = {
    "Not authenticated": "not_authenticated",
    "Invalid email or password": "invalid_credentials",
    "Email already registered": "email_taken",
    "Name already taken": "name_taken",
    "Too many requests. Try again later.": "rate_limited",
    "Your account uses Apple or Google sign-in, so it has no password to change.": "password_not_set",
    "Invalid or expired code": "reset_code_invalid",
    "Invalid access code": "access_code_invalid",
    "This is a private Frikt community. Enter the access code.": "community_private",
    "This invite link has expired. Ask for a new one or enter the code.": "invite_expired",
    "Enter this community's access code first": "community_code_required",
    "You were removed from this community": "community_removed",
    "Save your account to create a community": "guest_cannot_create_community",
    "Community not found": "community_not_found",
    "Frikt not found": "frikt_not_found",
    "Problem not found": "frikt_not_found",
}

# Validation errors (FastAPI 422): the text per error type. {min_length}/{max_length} come from the error.
VALIDATION_MESSAGES = {
    "es": {
        "string_too_short": "Debe tener al menos {min_length} caracteres.",
        "string_too_long": "Debe tener {max_length} caracteres o menos.",
        "missing": "Falta este dato.",
        "literal_error": "Valor no válido.",
        "email": "Introduce un correo válido.",
        "default": "Valor no válido.",
    },
}

# Messages with a variable part: (pattern for the English text, Spanish text using the named groups)
ERROR_PATTERNS = {
    "es": [
        (re.compile(r"^This account uses (?P<provider>.+) sign-in\. Use the (?P=provider) button\.$"),
         "Esta cuenta usa el inicio de sesión con {provider}. Usa el botón de {provider}."),
        (re.compile(r"^Rate limit exceeded\. Max 3 broadcasts per day\. You have sent (?P<n>\d+) today\.$"),
         "Límite superado. Máximo 3 envíos masivos al día. Hoy has enviado {n}."),
        (re.compile(r"^The code must be at least (?P<n>\d+) characters$"),
         "El código debe tener al menos {n} caracteres."),
        (re.compile(r"^You can own up to (?P<n>\d+) communities$"),
         "Puedes gestionar hasta {n} comunidades."),
        (re.compile(r"^Code '(?P<c>.+)' is too long \(max 32 chars\)$"),
         "El código '{c}' es demasiado largo (máximo 32 caracteres)."),
        (re.compile(r"^Code '(?P<c>.+)' contains invalid characters\. Use letters, numbers and underscore only\.$"),
         "El código '{c}' tiene caracteres no válidos. Usa solo letras, números y guion bajo."),
        (re.compile(r"^One of these codes is already in use by community '(?P<name>.+)'$"),
         "Uno de estos códigos ya lo usa la comunidad '{name}'."),
    ],
}

# ---------- Categories (by id) ----------
CATEGORY_NAMES = {
    "es": {
        "money": "Dinero",
        "work": "Trabajo",
        "health": "Salud",
        "home": "Hogar",
        "tech": "Tecnología",
        "school": "Estudios",
        "relationships": "Relaciones",
        "travel": "Viajes y transporte",
        "services": "Servicios",
        "other": "Otros",
        "local": "Comunidad",
    },
}

# Short names used inside badge texts ("Aprendiz de Viajes")
BADGE_CATEGORY_NAMES = {
    "es": {
        "money": "Dinero", "work": "Trabajo", "health": "Salud", "home": "Hogar", "tech": "Tecnología",
        "school": "Estudios", "relationships": "Relaciones", "travel": "Viajes", "services": "Servicios",
    },
}

# ---------- Daily themes (by mission id = category id) ----------
MISSION_TEXT = {
    "es": {
        "money": {"theme": "Dinero", "prompt": "¿Qué fricción odias al manejar tu dinero?"},
        "work": {"theme": "Trabajo", "prompt": "¿Qué te molesta de tu rutina diaria de trabajo?"},
        "health": {"theme": "Salud", "prompt": "¿Con qué fricción de salud te cruzas a menudo?"},
        "tech": {"theme": "Tecnología", "prompt": "¿Qué problema de tecnología no deja de molestarte?"},
        "home": {"theme": "Hogar", "prompt": "¿Qué te frustra de tu casa o de cómo vives?"},
        "travel": {"theme": "Viajes", "prompt": "¿Qué fricción encuentras al viajar o moverte?"},
        "relationships": {"theme": "Relaciones", "prompt": "¿Qué fricción de comunicación tienes con otras personas?"},
    },
}

# ---------- Badges (by id) ----------
BADGE_TEXT = {
    "es": {
        # A. Visit streaks
        "streak_2": {"name": "Solo mirando", "description": "Te está empezando a gustar el drama, ¿eh?"},
        "streak_7": {"name": "Enganche total", "description": "Una semana de pura fricción. Esta ya es tu casa."},
        "streak_14": {"name": "Visita habitual", "description": "Miras Frikt más que la cuenta del banco."},
        "streak_30": {"name": "Alcaldía de Frikt", "description": "Ya casi vives aquí. ¿Quieres una llave?"},
        "streak_100": {"name": "Amo los problemas", "description": "100 días quejándote. Busca ayuda. (Es broma, sigue así)."},
        # B. Explorer
        "explorer_3": {"name": "Curiosidad humana", "description": "Solo un vistazo rápido a las penas ajenas."},
        "explorer_25": {"name": "Fisgoneo oficial", "description": "Admítelo: te encanta enterarte de las historias de los demás."},
        "explorer_100": {"name": "Madriguera sin fondo", "description": "Has llegado oficialmente al fondo de la frustración humana."},
        # C. The relater
        "relater_1": {"name": "Somos más", "description": "Tu primera vez sintiendo la pena de otra persona. Eso nos une."},
        "relater_10": {"name": "Máster en empatía", "description": "Eres la amistad que todo el mundo necesita y nadie merece."},
        "relater_50": {"name": "Terapia gratuita", "description": "Has escuchado más problemas que un profesional."},
        "relater_200": {"name": "Pilar de la comunidad", "description": "El pegamento que mantiene unida a esta comunidad frustrada."},
        "relater_500": {"name": "Santidad Frikt", "description": "Tienes la paciencia de un dios. O te aburres muchísimo."},
        # D. Friction creator
        "creator_1": {"name": "Primer desahogo", "description": "Sienta bien soltarlo, ¿verdad?"},
        "creator_5": {"name": "Queja profesional", "description": "Está claro que tienes mucho de lo que quejarte. Nos encanta."},
        "creator_10": {"name": "Queja certificada", "description": "Nivel «quiero hablar con el encargado» desbloqueado. La dirección tiembla."},
        "drama_influencer": {"name": "Influencer del drama", "description": "Tu desgracia es oficialmente nuestro entretenimiento."},
        "universal_problem": {"name": "Problema universal", "description": "Has unido al mundo a través de una molestia compartida."},
        # E. The commenter
        "commenter_1": {"name": "Ayuda inesperada", "description": "Aconsejando a alguien que no conoces. Qué noble."},
        "commenter_10": {"name": "Rompehielos", "description": "Siempre tienes algo que decir, ¿verdad?"},
        "commenter_25": {"name": "Filosofía de internet", "description": "Pensamientos profundos sobre problemas superficiales."},
        # F. Social impact
        "impact_5": {"name": "No son imaginaciones tuyas", "description": "5 personas coinciden: eso es muy molesto."},
        "impact_25": {"name": "Dolor compartido", "description": "Has tocado un nervio. 25 nervios, para ser exactos."},
        "impact_100": {"name": "A todo el mundo le pasa", "description": "Felicidades, has encontrado un fallo en Matrix."},
        # G. Special milestones
        "follow_5": {"name": "Vecindad curiosa", "description": "Quieres saber de qué se queja todo el mundo, ¿a que sí?"},
        "og_member": {"name": "Miembro OG", "description": "Estabas aquí antes de que estuviera de moda. Frikt de pura cepa."},
        "early_frikter": {"name": "De los primeros", "description": "Viste el potencial de quejarse desde el principio."},
    },
}
# Category badges ("{category} Apprentice" / "{category} Master") are generated per category
for _cat_id, _cat_name in BADGE_CATEGORY_NAMES["es"].items():
    BADGE_TEXT["es"][f"category_{_cat_id}_apprentice"] = {
        "name": f"Aprendiz de {_cat_name}",
        "description": f"Acabas de llegar al drama de {_cat_name.lower()}.",
    }
    BADGE_TEXT["es"][f"category_{_cat_id}_master"] = {
        "name": f"Maestría en {_cat_name}",
        "description": f"Has derrotado al jefe final de los problemas de {_cat_name.lower()}.",
    }
