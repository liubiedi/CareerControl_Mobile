package expo.modules.devicestorage

import android.net.Uri
import android.util.AtomicFile
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class CareerDeviceStorageModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CareerDeviceStorage")

    AsyncFunction("getDirectory") {
      Uri.fromFile(directory()).toString()
    }

    AsyncFunction("getProfile") {
      val file = AtomicFile(File(directory(), "profile"))
      try {
        String(file.readFully(), Charsets.UTF_8)
      } catch (_: java.io.FileNotFoundException) {
        null
      }
    }

    AsyncFunction("saveProfile") { id: String ->
      val file = AtomicFile(File(directory(), "profile"))
      val output = file.startWrite()
      try {
        output.write(id.toByteArray(Charsets.UTF_8))
        file.finishWrite(output)
      } catch (error: Exception) {
        file.failWrite(output)
        throw error
      }
    }

    AsyncFunction("databaseExists") {
      File(directory(), "career.db").isFile
    }

    AsyncFunction("clear") {
      val directory = directory()
      AtomicFile(File(directory, "profile")).delete()
      for (name in listOf("career.db", "career.db-journal", "career.db-wal", "career.db-shm",
        "career-search.db", "career-search.db-journal", "career-search.db-wal", "career-search.db-shm")) {
        val file = File(directory, name)
        check(!file.exists() || file.delete())
      }
    }
  }

  private fun directory(): File {
    val context = checkNotNull(appContext.reactContext)
    val directory = File(context.noBackupFilesDir, "career-control")
    directory.mkdirs()
    check(directory.isDirectory)
    return directory
  }
}
