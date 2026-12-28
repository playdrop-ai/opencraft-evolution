import XCTest

final class FirstWorld: XCTestCase {
    func testSurvivalAndStyle() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        let status = app.staticTexts["stage"]
        let view = app.webViews.firstMatch
        XCTAssertTrue(status.waitForExistence(timeout: 15))
        for step in ["start", "mine", "looks", "free", "voxel", "back", "pass"] {
            let expected = NSPredicate(format: "label BEGINSWITH %@", step + " ")
            let update = XCTNSPredicateExpectation(predicate: expected, object: status)
            XCTAssertEqual(XCTWaiter().wait(for: [update], timeout: 45), .completed, "Waiting for \(step), saw \(status.label)")
            let point = status.label.split(separator: " ")
            print("OpenCraft", status.label)
            let photo = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            photo.name = step
            photo.lifetime = .keepAlways
            add(photo)
            if step == "pass" { break }
            XCTAssertEqual(point.count, 3)
            let x = try XCTUnwrap(Double(point[1])), y = try XCTUnwrap(Double(point[2]))
            let p = view.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
            if step == "mine" { p.press(forDuration: 5.6) } else { p.tap() }
        }
    }
}
