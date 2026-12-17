package com.epam.leaveapproval.config;

import com.epam.leaveapproval.domain.Employee;
import jakarta.servlet.http.HttpSession;

public interface ActorContextResolver {

    Employee getCurrentActor(HttpSession session);

    Employee switchActor(HttpSession session, String userId);
}
