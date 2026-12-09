using System.Security.Claims;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RescueGuideDB.Core.Entities;
using RescueGuideDB.Core.Enums;
using RescueGuideDB.Persistence;
using WebApplication1.Controllers;
using Xunit;

namespace RescueGuideDB.Tests;

public class EmergencyControllerTests
{
    private ApplicationDbContext GetDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseInMemoryDatabase(databaseName: Guid.NewGuid().ToString())
            .Options;
        return new ApplicationDbContext(options);
    }

    private EmergencyController CreateController(ApplicationDbContext context)
    {
        return new EmergencyController(context)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity())
                }
            }
        };
    }

    [Fact]
    public async Task Create_CompletedStatusWithoutEndedAt_SetsEndedAt()
    {
        // Arrange
        var context = GetDbContext();
        var controller = CreateController(context);
        var startedAt = DateTime.UtcNow.AddMinutes(-5);
        var emergency = new Emergency
        {
            StartedAt = startedAt,
            Status = EmergencyStatus.Completed,
            EndedAt = null
        };

        // Act
        var result = await controller.Create(emergency);

        // Assert
        Assert.IsType<CreatedAtActionResult>(result.Result);
        var created = await context.Emergencies.SingleAsync();
        Assert.Equal(EmergencyStatus.Completed, created.Status);
        Assert.NotNull(created.EndedAt);
    }

    [Fact]
    public async Task Create_ActiveStatus_LeavesEndedAtNull()
    {
        // Arrange
        var context = GetDbContext();
        var controller = CreateController(context);
        var emergency = new Emergency
        {
            StartedAt = DateTime.UtcNow,
            Status = EmergencyStatus.Active,
            EndedAt = null
        };

        // Act
        var result = await controller.Create(emergency);

        // Assert
        Assert.IsType<CreatedAtActionResult>(result.Result);
        var created = await context.Emergencies.SingleAsync();
        Assert.Equal(EmergencyStatus.Active, created.Status);
        Assert.Null(created.EndedAt);
    }

    [Fact]
    public async Task Close_SetsCompletedAndEndedAt_AndPreservesExistingEndedAt()
    {
        // Arrange
        var context = GetDbContext();
        var existingEndedAt = new DateTime(2026, 12, 9, 14, 0, 0, DateTimeKind.Utc);
        var activeEmergency = new Emergency
        {
            StartedAt = DateTime.UtcNow.AddMinutes(-10),
            Status = EmergencyStatus.Active,
            EndedAt = null
        };
        var completedEmergency = new Emergency
        {
            StartedAt = DateTime.UtcNow.AddMinutes(-20),
            Status = EmergencyStatus.Completed,
            EndedAt = existingEndedAt
        };
        context.Emergencies.AddRange(activeEmergency, completedEmergency);
        await context.SaveChangesAsync();

        var controller = CreateController(context);

        // Act
        var res1 = await controller.Close(activeEmergency.Id);
        var res2 = await controller.Close(completedEmergency.Id);

        // Assert
        Assert.IsType<NoContentResult>(res1);
        Assert.IsType<NoContentResult>(res2);

        var reloadedActive = await context.Emergencies.FindAsync(activeEmergency.Id);
        Assert.NotNull(reloadedActive);
        Assert.Equal(EmergencyStatus.Completed, reloadedActive.Status);
        Assert.NotNull(reloadedActive.EndedAt);

        var reloadedCompleted = await context.Emergencies.FindAsync(completedEmergency.Id);
        Assert.NotNull(reloadedCompleted);
        Assert.Equal(EmergencyStatus.Completed, reloadedCompleted.Status);
        Assert.Equal(existingEndedAt, reloadedCompleted.EndedAt);
    }
}
