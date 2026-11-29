import ExpoModulesCore
import Foundation

public class CareerDeviceStorageModule: Module {
  private let manager = FileManager.default

  public func definition() -> ModuleDefinition {
    Name("CareerDeviceStorage")

    AsyncFunction("getDirectory") { () -> String in
      try self.directory().absoluteString
    }

    AsyncFunction("getProfile") { () -> String? in
      let file = try self.directory().appendingPathComponent("profile")
      guard self.manager.fileExists(atPath: file.path) else { return nil }
      return try String(contentsOf: file, encoding: .utf8)
    }

    AsyncFunction("saveProfile") { (id: String) in
      let file = try self.directory().appendingPathComponent("profile")
      try id.write(to: file, atomically: true, encoding: .utf8)
    }

    AsyncFunction("databaseExists") { () -> Bool in
      let file = try self.directory().appendingPathComponent("career.db")
      return self.manager.fileExists(atPath: file.path)
    }

    AsyncFunction("clear") {
      let directory = try self.directory()
      for name in ["profile", "career.db", "career.db-journal", "career.db-wal", "career.db-shm",
        "career-search.db", "career-search.db-journal", "career-search.db-wal", "career-search.db-shm"] {
        let file = directory.appendingPathComponent(name)
        if self.manager.fileExists(atPath: file.path) { try self.manager.removeItem(at: file) }
      }
    }
  }

  private func directory() throws -> URL {
    let support = try manager.url(
      for: .applicationSupportDirectory,
      in: .userDomainMask,
      appropriateFor: nil,
      create: true
    )
    var directory = support.appendingPathComponent("CareerControlLocal", isDirectory: true)
    try manager.createDirectory(at: directory, withIntermediateDirectories: true)
    var properties = URLResourceValues()
    properties.isExcludedFromBackup = true
    try directory.setResourceValues(properties)
    return directory
  }
}
