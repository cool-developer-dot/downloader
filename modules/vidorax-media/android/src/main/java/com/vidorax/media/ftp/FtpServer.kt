package com.vidorax.media.ftp

import java.io.BufferedInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.text.SimpleDateFormat
import java.util.Collections
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.concurrent.thread

/**
 * Wrong passwords are paused for everyone at once, longer each time, so a six-digit password can't be guessed.
 */
class SignInGuard(private val now: () -> Long = System::currentTimeMillis) {
  private var wrong = 0
  private var pauses = 0
  private var pausedUntil = 0L

  /** Null while paused, else whether the password was right. */
  @Synchronized
  fun check(right: Boolean): Boolean? {
    if (now() < pausedUntil) return null
    if (right) {
      wrong = 0
      return true
    }
    if (++wrong >= TRIES) {
      wrong = 0
      pausedUntil = now() + (FIRST_PAUSE_MS shl pauses).coerceAtMost(LONGEST_PAUSE_MS)
      pauses = (pauses + 1).coerceAtMost(10)
    }
    return false
  }

  companion object {
    const val TRIES = 5
    const val FIRST_PAUSE_MS = 30_000L
    private const val LONGEST_PAUSE_MS = 15 * 60_000L
  }
}

/**
 * #887 FTP Server: shows [tree] to a computer on the same Wi-Fi (Windows Explorer, FileZilla, Finder…), to look at and
 * copy from. It can't change, add or delete anything. Passive connections only, each taken only from the computer that
 * signed in. Plain FTP (RFC 959) with UTF-8 names (2640), EPSV (2428), SIZE/MDTM/MLSD (3659). Pure JVM.
 */
class FtpServer(
  private val address: InetAddress,
  private val user: String,
  private val password: String,
  private val tree: () -> FtpTree,
  private val meter: TransferMeter,
  private val onUse: () -> Unit = {},
  private val guard: SignInGuard = SignInGuard(),
) {
  private val socket = ServerSocket()
  private val sessions = Collections.synchronizedSet(HashSet<Session>())

  @Volatile private var open = true
  val port: Int get() = socket.localPort

  /** Computers signed in now. */
  val signedIn: Int get() = synchronized(sessions) { sessions.filter { it.signedIn }.distinctBy { it.peer }.size }

  /** Throws when the port is taken. */
  fun start(port: Int) {
    socket.reuseAddress = true
    socket.bind(InetSocketAddress(address, port))
    thread(name = "ftp-accept", isDaemon = true) {
      while (open) {
        val client = try {
          socket.accept()
        } catch (_: IOException) {
          break
        }
        val session = Session(client)
        if (synchronized(sessions) { sessions.size < MAX_SESSIONS && sessions.add(session) }) {
          thread(name = "ftp-session", isDaemon = true) { session.run() }
        } else {
          runCatching { client.close() }
        }
      }
    }
  }

  fun stop() {
    open = false
    runCatching { socket.close() }
    synchronized(sessions) { sessions.toList() }.forEach { it.close() }
  }

  private inner class Session(private val control: Socket) {
    val peer: InetAddress = control.inetAddress
    @Volatile var signedIn = false
      private set
    private val out: OutputStream = control.getOutputStream()
    private var name: String? = null
    private var folder = "/"
    private var restart = 0L
    private var passive: ServerSocket? = null
    @Volatile private var data: Socket? = null

    fun close() {
      runCatching { control.close() }
      runCatching { passive?.close() }
      runCatching { data?.close() }
    }

    fun run() {
      try {
        control.soTimeout = IDLE_MS
        val input = BufferedInputStream(control.getInputStream())
        reply("220 VidoraX")
        while (open) {
          val line = readLine(input) ?: break
          onUse()
          val command = line.substringBefore(' ').uppercase(Locale.ROOT)
          val argument = line.substringAfter(' ', "")
          if (command == "QUIT") {
            reply("221 Goodbye")
            break
          }
          handle(command, argument)
        }
      } catch (_: SocketTimeoutException) {
        runCatching { reply("421 Not used for a while") }
      } catch (_: IOException) {
        // The computer went away.
      } finally {
        close()
        sessions.remove(this)
      }
    }

    private fun handle(command: String, argument: String) {
      when (command) {
        "USER" -> {
          signedIn = false
          name = argument
          reply("331 Password, please")
        }
        "PASS" -> signIn(argument)
        "AUTH", "PBSZ", "PROT" -> reply("502 Not available")
        "SYST" -> reply("215 UNIX Type: L8")
        "FEAT" -> reply("211-Features:\r\n UTF8\r\n EPSV\r\n SIZE\r\n MDTM\r\n REST STREAM\r\n MLST type*;size*;modify*;\r\n211 End")
        "OPTS" -> reply(if (argument.startsWith("UTF8", ignoreCase = true)) "200 UTF-8 names" else "501 No such option")
        "NOOP" -> reply("200 OK")
        else -> if (signedIn) signedIn(command, argument) else reply("530 Sign in first")
      }
    }

    private fun signIn(given: String) {
      // Explorer and browsers try "anonymous" first: that is no guess at the password.
      if (!name.equals(user, ignoreCase = true)) return reply("530 Sign in with the name and password shown in VidoraX")
      when (guard.check(given.trim() == password)) {
        true -> {
          signedIn = true
          reply("230 Welcome")
        }
        false -> {
          Thread.sleep(WRONG_DELAY_MS)
          reply("530 Wrong password")
        }
        null -> reply("530 Too many wrong passwords. Wait a little, then try again")
      }
    }

    private fun signedIn(command: String, argument: String) {
      val offset = restart
      // Some programs open the data port between REST and RETR.
      if (command != "PASV" && command != "EPSV" && command != "TYPE") restart = 0
      when (command) {
        "PWD", "XPWD" -> reply("257 \"${folder.replace("\"", "\"\"")}\"")
        "CWD", "XCWD" -> enter(FtpTree.resolve(folder, argument))
        "CDUP", "XCUP" -> enter(FtpTree.resolve(folder, ".."))
        "TYPE" -> reply("200 OK")
        "MODE" -> reply(if (argument.equals("S", ignoreCase = true)) "200 OK" else "504 Stream only")
        "STRU" -> reply(if (argument.equals("F", ignoreCase = true)) "200 OK" else "504 Files only")
        "ALLO" -> reply("202 Not needed")
        "PASV" -> {
          val port = listen()
          reply("227 Entering Passive Mode (${address.hostAddress!!.replace('.', ',')},${port shr 8},${port and 255})")
        }
        "EPSV" -> if (argument.equals("ALL", ignoreCase = true)) reply("200 OK") else reply("229 Entering Extended Passive Mode (|||${listen()}|)")
        "PORT", "EPRT" -> reply("502 Use passive mode")
        "REST" -> {
          restart = argument.trim().toLongOrNull()?.takeIf { it >= 0 } ?: 0
          reply("350 Restarting at $restart")
        }
        "LIST" -> list(argument) { entries -> entries.joinToString("") { unixLine(it) } }
        "NLST" -> list(argument) { entries -> entries.joinToString("") { "${it.name}\r\n" } }
        "MLSD" -> list(argument) { entries -> entries.joinToString("") { "${facts(it.file)} ${it.name}\r\n" } }
        "MLST" -> {
          val path = FtpTree.resolve(folder, argument)
          if (tree().isFolder(path) || tree().file(path) != null) {
            reply("250-\r\n ${facts(tree().file(path))} $path\r\n250 End")
          } else {
            missing()
          }
        }
        "SIZE" -> file(argument)?.let { reply("213 ${it.size}") } ?: missing()
        "MDTM" -> file(argument)?.let { reply("213 ${utc(it.modifiedAt)}") } ?: missing()
        "RETR" -> retrieve(argument, offset)
        "ABOR" -> reply("226 Nothing is being sent")
        "STAT", "HELP" -> reply("211 VidoraX: look and copy only")
        "STOR", "STOU", "APPE", "DELE", "RMD", "XRMD", "MKD", "XMKD", "RNFR", "RNTO", "MFMT" -> reply("550 VidoraX's files can be copied, not changed")
        else -> reply("502 Not available")
      }
    }

    private fun missing() = reply("550 There is no such file or folder")

    private fun file(argument: String): FtpFile? = tree().file(FtpTree.resolve(folder, argument))

    private fun enter(path: String) {
      if (!tree().isFolder(path)) return missing()
      folder = path
      reply("250 OK")
    }

    private fun list(argument: String, text: (List<FtpTree.Entry>) -> String) {
      val now = tree()
      // Some programs send options as `ls` has them ("-la").
      val asked = argument.split(' ').dropWhile { it.startsWith("-") }.joinToString(" ")
      val path = FtpTree.resolve(folder, asked)
      val entries = now.list(path) ?: now.entry(path)?.let { listOf(it) } ?: return missing()
      send { it.write(text(entries).toByteArray()) }
    }

    private fun retrieve(argument: String, offset: Long) {
      val file = file(argument) ?: return missing()
      val input = try {
        file.open()
      } catch (_: Exception) {
        return reply("550 This file can't be read any more")
      }
      input.use { source ->
        if (offset > 0 && !skip(source, offset)) return reply("551 The file is shorter than that")
        meter.counting(source, file.name, (file.size - offset).coerceAtLeast(0)).use { counted ->
          send { output ->
            val buffer = ByteArray(BUFFER)
            while (true) {
              val read = counted.read(buffer)
              if (read < 0) break
              output.write(buffer, 0, read)
              onUse()
            }
          }
        }
      }
    }

    private fun skip(input: InputStream, bytes: Long): Boolean {
      var left = bytes
      while (left > 0) {
        val skipped = input.skip(left)
        if (skipped > 0) left -= skipped else if (input.read() < 0) return false else left -= 1
      }
      return true
    }

    /** Opens a port for the next transfer; the computer connects to it. */
    private fun listen(): Int {
      runCatching { passive?.close() }
      return ServerSocket(0, 2, address).also { passive = it }.localPort
    }

    private fun send(write: (OutputStream) -> Unit) {
      val waiting = passive ?: return reply("425 Use passive mode first")
      passive = null
      reply("150 Here it comes")
      val sent = runCatching {
        waiting.use { accept(it) }.use { connection ->
          data = connection
          connection.soTimeout = IDLE_MS
          connection.getOutputStream().use { write(it) }
        }
      }.isSuccess
      data = null
      reply(if (sent) "226 Done" else "426 The connection was closed")
    }

    /** Only the computer that signed in gets the file, whoever else finds the port. */
    private fun accept(waiting: ServerSocket): Socket {
      waiting.soTimeout = CONNECT_MS
      while (true) {
        val connection = waiting.accept()
        if (connection.inetAddress == peer) return connection
        connection.close()
      }
    }

    private fun reply(text: String) {
      out.write("$text\r\n".toByteArray())
      out.flush()
    }
  }

  companion object {
    private const val MAX_SESSIONS = 12
    private const val IDLE_MS = 10 * 60_000
    private const val CONNECT_MS = 15_000
    private const val WRONG_DELAY_MS = 500L
    private const val BUFFER = 64 * 1024
    private const val LONGEST_LINE = 4096
    private const val HALF_YEAR_MS = 182L * 24 * 60 * 60 * 1000

    /** One command line, without its end; null when the connection closed or the line is no command. */
    private fun readLine(input: InputStream): String? {
      val bytes = java.io.ByteArrayOutputStream()
      while (true) {
        when (val byte = input.read()) {
          -1 -> return null
          '\n'.code -> return bytes.toString("UTF-8").trimEnd('\r')
          // Telnet's "interrupt", sent before ABOR.
          0xFF, 0xF4, 0xF2 -> if (bytes.size() in 1 until LONGEST_LINE) bytes.write(byte)
          else -> if (bytes.size() >= LONGEST_LINE) return null else bytes.write(byte)
        }
      }
    }

    private fun utc(time: Long): String = format("yyyyMMddHHmmss", time, TimeZone.getTimeZone("UTC"))

    private fun format(pattern: String, time: Long, zone: TimeZone = TimeZone.getDefault()) =
      SimpleDateFormat(pattern, Locale.US).apply { timeZone = zone }.format(Date(time))

    private fun facts(file: FtpFile?): String =
      if (file == null) "type=dir;" else "type=file;size=${file.size};modify=${utc(file.modifiedAt)};"

    /** A line of `ls -l`: the time of day for this half year, else the year. */
    internal fun unixLine(entry: FtpTree.Entry, now: Long = System.currentTimeMillis()): String {
      val file = entry.file ?: return "dr-xr-xr-x 1 vidorax vidorax 0 ${format("MMM dd HH:mm", now)} ${entry.name}\r\n"
      val recent = file.modifiedAt in (now - HALF_YEAR_MS)..(now + 24 * 60 * 60 * 1000)
      return "-r--r--r-- 1 vidorax vidorax ${file.size} ${format(if (recent) "MMM dd HH:mm" else "MMM dd  yyyy", file.modifiedAt)} ${entry.name}\r\n"
    }
  }
}
